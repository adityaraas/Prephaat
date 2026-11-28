import { createHash } from 'node:crypto';
import type { TransactionSql } from 'postgres';
import { sql } from './db.ts';
import { validateSyllabusTag } from './syllabus.ts';

export class PlannerError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
type Block = { id:string; date:string; time:string; minutes:number; type:'study'|'revision'; subject:string|null; title:string; materialId:string|null; task:number|null; done:boolean; syllabus_node_id:string|null };
const columns = `id, date::text, to_char(start_time,'HH24:MI') AS time, duration AS minutes, kind AS type, subject, title, linked_material AS "materialId", checklist_task AS task, completed AS done,syllabus_node_id`;
export function plannerObject(value:unknown): Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlannerError('Invalid planner data.');
  return value as Record<string,unknown>;
}
export function plannerDate(value:unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01' || value > '2200-12-31' || Number.isNaN(Date.parse(value+'T12:00:00Z')) || new Date(value+'T12:00:00Z').toISOString().slice(0,10) !== value) throw new PlannerError('Choose a valid calendar date.');
  return value;
}
function completed(value:unknown) { if (typeof value !== 'boolean') throw new PlannerError('Completion must be true or false.');return value; }
function taskIndex(value:unknown) { if (!Number.isInteger(value) || Number(value)<0 || Number(value)>3) throw new PlannerError('Choose a valid checklist task.');return Number(value); }
export function plannerBlock(value:unknown): Block {
  const b=plannerObject(value);
  if (typeof b.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(b.id)) throw new PlannerError('Invalid block ID.');
  const date=plannerDate(b.date);
  if (typeof b.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time)) throw new PlannerError('Choose a valid start time.');
  if (!Number.isInteger(b.minutes) || Number(b.minutes)<5 || Number(b.minutes)>480 || Number(b.time.slice(0,2))*60+Number(b.time.slice(3))+Number(b.minutes)>1440) throw new PlannerError('Use a duration of 5–480 minutes that finishes within the day.');
  if (b.type !== 'study' && b.type !== 'revision') throw new PlannerError('Choose Study or Revision.');
  if (typeof b.title !== 'string' || !b.title.trim() || b.title.trim().length>200) throw new PlannerError('Enter a title up to 200 characters.');
  if (b.subject != null && (typeof b.subject !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(b.subject))) throw new PlannerError('Invalid subject.');
  if (b.materialId != null && (typeof b.materialId !== 'string' || b.materialId.length>500)) throw new PlannerError('Invalid linked material.');
  if(b.syllabus_node_id!=null&&(typeof b.syllabus_node_id!=='string'||!b.syllabus_node_id||b.syllabus_node_id.length>500))throw new PlannerError('Invalid syllabus_node_id.');
  return {id:b.id,date,time:b.time,minutes:Number(b.minutes),type:b.type,title:b.title.trim(),subject:b.subject as string|null??null,materialId:b.materialId as string|null??null,task:b.task==null?null:taskIndex(b.task),done:b.done==null?false:completed(b.done),syllabus_node_id:b.syllabus_node_id as string|null??null};
}
function settings(value:unknown) {
  const s=plannerObject(value);const exam=s.exam==null||s.exam===''?null:plannerDate(s.exam);
  if (s.hours!=null && (typeof s.hours!=='number'||!Number.isFinite(s.hours)||s.hours<0.25||s.hours>16)) throw new PlannerError('Daily study hours must be between 0.25 and 16.');
  return {exam,hours:s.hours as number|null??null};
}
async function readSettings(db:TransactionSql, user:number) {
  const [row]=await db`SELECT exam_date::text AS exam, daily_hours AS hours FROM planner_settings WHERE account_id=${user}`;
  return {exam:row?.exam||'',hours:row?.hours==null?null:Number(row.hours)};
}
async function writeCheck(db:TransactionSql,user:number,date:string,task:number,done:boolean) {
  await db`INSERT INTO planner_checklist_tasks(account_id,date,task_index,completed) VALUES (${user},${date},${task},${done}) ON CONFLICT(account_id,date,task_index) DO UPDATE SET completed=EXCLUDED.completed,updated_at=NOW()`;
  await db`UPDATE planner_blocks SET completed=${done},updated_at=NOW() WHERE account_id=${user} AND date=${date} AND checklist_task=${task} AND deleted_at IS NULL`;
}
async function linkedCompletion(db:TransactionSql,user:number,b:Block) {
  if (b.task===null) return b.done;
  const [check]=await db`SELECT completed FROM planner_checklist_tasks WHERE account_id=${user} AND date=${b.date} AND task_index=${b.task}`;
  return check?.completed??false;
}
async function insertBlock(db:TransactionSql,user:number,b:Block,importing=false) {
  await validateSyllabusTag(b.syllabus_node_id,db);
  const done=await linkedCompletion(db,user,b);
  const rows=await db`INSERT INTO planner_blocks(account_id,id,date,start_time,duration,kind,subject,title,linked_material,checklist_task,completed,syllabus_node_id) VALUES (${user},${b.id},${b.date},${b.time},${b.minutes},${b.type},${b.subject},${b.title},${b.materialId},${b.task},${done},${b.syllabus_node_id}) ON CONFLICT(account_id,id) DO NOTHING RETURNING id`;
  if (!rows.length&&!importing) throw new PlannerError('A block with this ID already exists or was deleted. Refresh your plan.',409);
}
export async function plannerSnapshot(user:number) {
  return sql.begin(async db=>{
    // A consistent account snapshot while another device is saving.
    await db`SELECT pg_advisory_xact_lock(${user}, 7317)`;
    const [setting]=await db`SELECT exam_date::text AS exam,daily_hours AS hours FROM planner_settings WHERE account_id=${user}`;
    const blocks=await db.unsafe(`SELECT ${columns} FROM planner_blocks WHERE account_id=$1 AND deleted_at IS NULL ORDER BY date,start_time,id`,[user]);
    const tasks=await db`SELECT date::text,task_index AS task,completed FROM planner_checklist_tasks WHERE account_id=${user} ORDER BY date,task_index`;
    const checks:Record<string,number[]>={};
    for (const task of tasks) { checks[task.date]??=[];if(task.completed) checks[task.date].push(task.task); }
    return {exam:setting?.exam||'',hours:setting?.hours==null?null:Number(setting.hours),settingsExists:!!setting,blocks,checks};
  });
}
export async function plannerRead(user:number,path:string) {
  if(path==='/api/planner')return plannerSnapshot(user);
  if(path==='/api/planner/blocks')return {blocks:await sql.unsafe(`SELECT ${columns} FROM planner_blocks WHERE account_id=$1 AND deleted_at IS NULL ORDER BY date,start_time,id`,[user])};
  const match=path.match(/^\/api\/planner\/blocks\/([A-Za-z0-9_-]{1,100})$/);
  if(match) {
    const [block]=await sql.unsafe(`SELECT ${columns} FROM planner_blocks WHERE account_id=$1 AND id=$2 AND deleted_at IS NULL`,[user,match[1]]);
    if(!block)throw new PlannerError('Block not found.',404);return {block};
  }
  throw new PlannerError('Planner route not found.',404);
}
export async function plannerMutation(user:number,method:string,path:string,value:unknown) {
  const envelope=plannerObject(value),opId=envelope.operationId;
  if (typeof opId!=='string'||!/^[a-f0-9-]{36}$/i.test(opId)) throw new PlannerError('A unique operation ID is required.');
  const data=plannerObject(envelope.data);
  const fingerprint=createHash('sha256').update(JSON.stringify([method,path,data])).digest('hex');
  return sql.begin(async db=>{
    await db`SELECT pg_advisory_xact_lock(${user}, 7317)`;
    const [prior]=await db`SELECT fingerprint FROM planner_operations WHERE account_id=${user} AND operation_id=${opId}`;
    if (prior) { if(prior.fingerprint!==fingerprint) throw new PlannerError('Operation ID was already used for a different change.',409);return {ok:true,replayed:true}; }
    const match=path.match(/^\/api\/planner\/blocks\/([A-Za-z0-9_-]{1,100})(\/complete)?$/);
    if (path==='/api/planner/settings'&&['PUT','PATCH'].includes(method)) {
      const next=settings({...await readSettings(db,user),...data});
      await db`INSERT INTO planner_settings(account_id,exam_date,daily_hours) VALUES (${user},${next.exam},${next.hours}) ON CONFLICT(account_id) DO UPDATE SET exam_date=EXCLUDED.exam_date,daily_hours=EXCLUDED.daily_hours,updated_at=NOW()`;
    } else if(path==='/api/planner/blocks'&&method==='POST') {
      await insertBlock(db,user,plannerBlock(data));
    } else if(match) {
      const id=match[1];
      const [old]=await db.unsafe(`SELECT ${columns} FROM planner_blocks WHERE account_id=$1 AND id=$2 AND deleted_at IS NULL`,[user,id]);
      if(method==='DELETE'&&!match[2]) {
        await db`UPDATE planner_blocks SET deleted_at=NOW(),updated_at=NOW() WHERE account_id=${user} AND id=${id} AND deleted_at IS NULL`;
      } else {
        if(!old) throw new PlannerError('This block was deleted on another device. Your change is still queued.',404);
        if(match[2]&&method==='PUT') {
          const done=completed(data.done);
          if(old.task!==null) await writeCheck(db,user,old.date,old.task,done);
          else await db`UPDATE planner_blocks SET completed=${done},updated_at=NOW() WHERE account_id=${user} AND id=${id}`;
        } else if(!match[2]&&['PATCH','PUT'].includes(method)) {
          const next=plannerBlock({...old,...data,id});const done=await linkedCompletion(db,user,next);
          if(next.syllabus_node_id!==old.syllabus_node_id)await validateSyllabusTag(next.syllabus_node_id,db);
          await db`UPDATE planner_blocks SET date=${next.date},start_time=${next.time},duration=${next.minutes},kind=${next.type},subject=${next.subject},title=${next.title},linked_material=${next.materialId},checklist_task=${next.task},completed=${done},syllabus_node_id=${next.syllabus_node_id},updated_at=NOW() WHERE account_id=${user} AND id=${id}`;
        } else throw new PlannerError('Planner operation not supported.',405);
      }
    } else if(path==='/api/planner/checklist'&&method==='PUT') {
      await writeCheck(db,user,plannerDate(data.date),taskIndex(data.task),completed(data.done));
    } else if(path==='/api/planner/migrate'&&method==='POST') {
      if(typeof data.clientId!=='string'||!/^[a-f0-9-]{36}$/i.test(data.clientId)) throw new PlannerError('Invalid migration ID.');
      const [already]=await db`SELECT client_id FROM planner_migrations WHERE account_id=${user} AND client_id=${data.clientId}`;
      if(!already) {
        const legacy=plannerObject(data.plan??{});const checks=plannerObject(data.checks??{});
        if(!Array.isArray(legacy.blocks)||legacy.blocks.length>5000||Object.keys(checks).length>5000) throw new PlannerError('Browser import is too large or invalid. The original copy has been kept.');
        const taskRows:{date:string;task:number;done:boolean}[]=[];
        for(const [date,items] of Object.entries(checks)) {
          plannerDate(date);if(!Array.isArray(items)||items.some(x=>!Number.isInteger(x)||x<0||x>3)) throw new PlannerError('Invalid browser checklist. The original copy has been kept.');
          for(let task=0;task<4;task++) taskRows.push({date,task,done:items.includes(task)});
        }
        if(taskRows.length) await db`INSERT INTO planner_checklist_tasks(account_id,date,task_index,completed) SELECT ${user},c.date::date,c.task,c.done FROM jsonb_to_recordset(${db.json(taskRows)}) AS c(date text,task integer,done boolean) ON CONFLICT(account_id,date,task_index) DO NOTHING`;
        const imported=settings(legacy);
        if(data.hasSettings===true) await db`INSERT INTO planner_settings(account_id,exam_date,daily_hours) VALUES (${user},${imported.exam},${imported.hours}) ON CONFLICT(account_id) DO NOTHING`;
        const blocks=legacy.blocks.map(plannerBlock);
        for(const tag of new Set(blocks.map(b=>b.syllabus_node_id).filter(Boolean)))await validateSyllabusTag(tag,db);
        if(new Set(blocks.map(b=>b.id)).size!==blocks.length) throw new PlannerError('The browser import has duplicate block IDs. Its original copy has been kept.');
        if(blocks.length) await db`
          INSERT INTO planner_blocks(account_id,id,date,start_time,duration,kind,subject,title,linked_material,checklist_task,completed,syllabus_node_id)
          SELECT ${user},b.id,b.date::date,b.time::time,b.minutes,b.type,b.subject,b.title,b."materialId",b.task,
            CASE WHEN b.task IS NULL THEN b.done ELSE COALESCE(c.completed,false) END,b.syllabus_node_id
          FROM jsonb_to_recordset(${db.json(blocks)}) AS b(id text,date text,time text,minutes integer,type text,subject text,title text,"materialId" text,task integer,done boolean,syllabus_node_id text)
          LEFT JOIN planner_checklist_tasks c ON c.account_id=${user} AND c.date=b.date::date AND c.task_index=b.task
          ON CONFLICT(account_id,id) DO NOTHING
        `;
        // A newly imported checklist also updates previously imported linked blocks.
        await db`UPDATE planner_blocks b SET completed=c.completed,updated_at=NOW() FROM planner_checklist_tasks c WHERE b.account_id=${user} AND c.account_id=b.account_id AND c.date=b.date AND c.task_index=b.checklist_task AND b.deleted_at IS NULL`;
        await db`INSERT INTO planner_migrations(account_id,client_id) VALUES (${user},${data.clientId})`;
      }
    } else throw new PlannerError('Planner route not found.',404);
    await db`INSERT INTO planner_operations(account_id,operation_id,fingerprint) VALUES (${user},${opId},${fingerprint})`;
    return {ok:true,replayed:false};
  });
}
