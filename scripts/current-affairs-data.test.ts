import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {currentAffairsCardFields,dailyDigest,indiaDate,mergeCurrentArchive,syllabusFor,type StudyArchive,type StudyIssue} from '../current-affairs-study.ts';
import {getCurrentAffairsArchive} from '../current-affairs.ts';

const item=(overrides:Partial<StudyIssue>={}):StudyIssue=>({id:'a',title:'Inflation statistics released',published:'2026-10-27',url:'https://www.pib.gov.in/PressReleasePage.aspx?PRID=123&lang=1',source:'PIB',topics:['Economy'],whyInNews:'Reported development',summary:['Source-checked summary'],syllabus:syllabusFor('CPI inflation'),...overrides});
const archive=(items:StudyIssue[]=[]):StudyArchive=>({generatedAt:'2026-10-04T00:00:00Z',range:{start:'2025-04-04',end:'2026-10-04'},selection:'Study issues',months:[{id:'2026-10',partial:true,items}]});

test('legacy stories get card fields and explicit editorial fields take precedence', () => {
  const legacy = item({ topics: [], summary: [], whyInNews: '' });
  const defaults = currentAffairsCardFields(legacy);
  assert.equal(defaults.gsPaper, 'GS3');
  assert.equal(defaults.subject, 'economy');
  assert.equal(defaults.cardSummary, legacy.title);
  assert.equal(defaults.whyMatters, 'Examine the economic mechanism, measurement concepts and distributional effects.');
  assert(defaults.keywords.length >= 2 && defaults.keywords.length <= 3);
  const essay = item({
    gsPaper: 'Essay', subject: 'Economy', syllabus: [], keywords: ['CPI', 'Inflation'],
    cardSummary: 'An editorial summary.', whyMatters: 'Use it to illustrate the effects of inflation.',
  });
  const fields = currentAffairsCardFields(essay);
  assert.equal(fields.gsPaper, 'Essay');
  assert.equal(fields.cardSummary, essay.cardSummary);
  assert.equal(fields.whyMatters, essay.whyMatters);
  assert.deepEqual(fields.keywords.slice(0, 2), essay.keywords);
  assert.equal(mergeCurrentArchive(archive([essay]), [], '2026-10-28').months[0].items.length, 1);
});

test('today uses India time around midnight, not the server timezone',()=>{
  assert.equal(indiaDate(new Date('2026-10-27T20:00:00Z')),'2026-10-28');
});
test('UPSC classification rejects publicity and maps relevant news precisely',()=>{
  assert.equal(syllabusFor('Ministry conducts cleanliness drive under special campaign').length,0);
  assert.equal(syllabusFor('Cricket match result').length,0);
  assert(syllabusFor('CBD biodiversity conservation').some(link=>link.subject==='environment'));
  assert(syllabusFor('CARA child adoption consultation').some(link=>link.paper==='GS II'));
  assert(syllabusFor('Manuscript heritage conservation').some(link=>link.paper==='GS I'));
  assert(syllabusFor('Anti-corruption and public integrity').some(link=>link.paper==='GS IV'));
  assert(!syllabusFor('CPI party protests election commission policy').some(link=>link.subject==='economy'),'The political party acronym must not be treated as consumer inflation');
  assert(syllabusFor('Border security and terrorist financing').some(link=>link.subject==='security'));
});
test('rolling coverage extends through today while preserving actual source dates',()=>{
  const result=mergeCurrentArchive(archive([item()]),[],'2026-10-28','2026-10-28T08:00:00Z');
  assert.equal(result.range.end,'2026-10-28');assert.equal(result.range.start,'2025-04-28');assert.equal(result.latestPublished,'2026-10-27');
  assert.equal(result.months.length,19);assert.equal(result.months[0].items[0].published,'2026-10-27');
});
test('the daily digest prioritises major developments and covers different subjects',()=>{
  const development=item({id:'policy',title:'RBI Monetary Policy Committee holds repo rate'});
  const duplicate=item({id:'copy',title:'RBI Monetary Policy Committee holds repo rate!'});
  const other=item({id:'agriculture',title:'Agricultural exports increase'});
  const environment=item({id:'wetland',title:'Wetland conservation updated',syllabus:syllabusFor('Wetland conservation')});
  const older=item({id:'old',published:'2026-10-20'});
  const future=item({id:'future',published:'2026-10-29'});
  const digest=dailyDigest([other,environment,development,duplicate,older,future],'2026-10-28');
  assert.deepEqual(digest,{date:'2026-10-28',edition:'2026-10-27',ids:['policy','wetland','agriculture']});
  assert.deepEqual(dailyDigest([older],'2026-10-28'),{date:'2026-10-28',edition:null,ids:[]});
  assert.deepEqual(dailyDigest([development,future],'2026-10-29').ids,['future']);
  assert.deepEqual(syllabusFor('RBI imposes monetary penalty on a co-operative bank'),[]);
  assert.deepEqual(syllabusFor('Commerce Ministry organises series of workshops on free trade agreements'),[]);
});
test('curated explanations override live headlines for the same PIB release',()=>{
  const prepared=item({id:'prepared',summary:['Prepared explanation']});
  const live=item({id:'live',url:'https://pib.gov.in/PressReleasePage.aspx?lang=1&PRID=123&reg=3',summary:[]});
  const result=mergeCurrentArchive(archive([prepared]),[live],'2026-10-28');
  assert.equal(result.months[0].items.length,1);assert.equal(result.months[0].items[0].id,'prepared');
});
test('future, malformed, non-HTTPS and off-syllabus items are excluded',()=>{
  const result=mergeCurrentArchive(archive(),[item({published:'2026-10-29'}),item({published:'2026-02-31'}),item({url:'javascript:alert(1)'}),item({url:'not a URL'}),item({syllabus:[]})],'2026-10-28');
  assert.equal(result.months.flatMap(month=>month.items).length,0);
});
test('the published archive has official additions and explicit current coverage',()=>{
  const data=JSON.parse(readFileSync(new URL('../public/data/monthly-current-affairs.json',import.meta.url),'utf8'));
  const added=data.months.flatMap((month:any)=>month.items).filter((entry:any)=>entry.source==='Press Information Bureau');
  assert(added.length>=15);assert(data.range.end>='2026-10-28');
  assert(added.every((entry:any)=>entry.summary.length===10&&entry.syllabus.length));
  assert(added.some((entry:any)=>entry.syllabus.some((link:any)=>link.paper==='GS I')));
});

test('every bundled story can be rendered as a card, including older syllabus entries without a subject', () => {
  for (const file of ['current-affairs-latest.json', 'monthly-current-affairs.json']) {
    const snapshot = JSON.parse(readFileSync(new URL('../public/data/' + file, import.meta.url), 'utf8')) as StudyArchive;
    for (const issue of snapshot.months.flatMap(month => month.items)) {
      const fields = currentAffairsCardFields(issue);
      assert(fields.subject && fields.cardSummary && fields.whyMatters, issue.title);
      assert(fields.keywords.length >= 2 && fields.keywords.length <= 3, issue.title);
    }
  }
});

test('live PIB and RBI releases reach the current edition with original publication dates',async t=>{
  const today=indiaDate();
  const dateText=new Date(today+'T12:00:00Z').toUTCString().slice(5,16);
  const courtTitle='Supreme Court upholds protections in an electoral law';
  const rbiTitle='RBI Monetary Policy Committee publishes its resolution';
  const rss=(title:string,url:string)=>`<item><title>${title}</title><link>${url}</link><pubDate>${dateText} 12:00:00 GMT</pubDate></item>`;
  t.mock.method(globalThis,'fetch',async (url:string)=>{
    if(url.includes('AllRelease.aspx'))return new Response(`<li><a href="PressReleseDetail.aspx?PRID=987654321">${courtTitle}</a><span>Posted on: ${dateText}</span></li>`);
    if(url.includes('pressreleases_rss.xml'))return new Response('<rss>'+rss(rbiTitle,'http://rbi.org.in/scripts/?id=4321')+
      rss('RBI imposes monetary penalty on a bank','https://rbi.org.in/scripts/penalty')+'</rss>');
    if(url.includes('RssMain.aspx'))return new Response('<rss>'+rss(courtTitle,'https://pib.gov.in/PressReleaseDetail.aspx?PRID=987654321')+'</rss>');
    return new Response(null,{status:503});
  });
  const savedDate=new Date(today+'T12:00:00Z');
  savedDate.setUTCDate(savedDate.getUTCDate()-45);
  const savedIssue=item({
    id:'persisted-current-affairs',
    kind:'Live source headline',
    priority:8,
    published:savedDate.toISOString().slice(0,10),
    url:'https://www.pib.gov.in/PressReleasePage.aspx?PRID=987654322',
  });
  const result=await getCurrentAffairsArchive(Promise.resolve([savedIssue]));
  const digest=result.digest as ReturnType<typeof dailyDigest>;
  const live=result.months.flatMap(month=>month.items).filter(issue=>issue.kind==='Live source headline'&&issue.priority&&issue.published===today);
  assert.equal(result.liveAvailable,true);
  assert.equal(digest.edition,today);
  assert.deepEqual(live.map(issue=>issue.title).sort(),[courtTitle,rbiTitle].sort());
  assert(live.every(issue=>issue.published===today&&digest.ids.includes(issue.id)));
  assert(live.every(issue=>issue.url.startsWith('https://')));
  assert(result.months.flatMap(month=>month.items).some(issue=>issue.id===savedIssue.id));
});
