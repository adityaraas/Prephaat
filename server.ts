import "dotenv/config";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { sql } from "./db.ts";
import { ensureAuthTables } from "./schema.ts";
import {
  createSession,
  destroySession,
  getAccountFromRequest,
  hashPassword,
  publicAccount,
  sessionCookie,
  verifyPassword,
} from "./auth.ts";
import { getCurrentAffairs, getCurrentAffairsArchive } from "./current-affairs.ts";
import { currentAffairsCardFields } from "./current-affairs-study.ts";
import { collectCurrentAffairs, ensureCurrentAffairsTable, loadSavedCurrentAffairs } from "./current-affairs-store.ts";
import { getAttempt, getPerformance, getTracker, gradeQuiz, gradeSamplePrelims, gradeTest, isQuizSubject, listAttempts, saveAttempt, startQuiz, startTest, subjectLabel } from "./quiz.ts";
import { addMaterial, deleteMaterial, listFacultyMaterials, listPublishedMaterials, promoteToFaculty } from "./materials.ts";
import {
  clearGoogleStateCookie,
  createGoogleState,
  exchangeGoogleCode,
  googleAuthUrl,
  googleConfigured,
  upsertGoogleAccount,
  validGoogleState,
} from "./google.ts";
import { SURVEY_KEYS, signedGetUrl } from "./storage.ts";
import { answerChat } from "./chat.ts";
import { parseAnswerInput, reviewAnswer, ReviewError } from "./answer-review.ts";
import { isStaff, staffOnlyRoute } from './roles.ts';
import { plannerRead, plannerMutation, PlannerError } from './planner.ts';
import { getSyllabusTree, contentSyllabusTags, validateSyllabusTag, SyllabusError } from './syllabus.ts';
import { EditorialError, getEditorialAnalysis, getEditorialCatalog, getEditorialDiagramKey } from "./editorials.ts";
import { getSubjectPage, getSubjectProgress, setSubjectTopicProgress, SubjectPageError } from './subjects.ts';
import { getMainsFeedback, isAnswerId, listMainsAnswers, mainsFeedbackEnabled, MainsError, publicMainsQuestion, submitMainsAnswer } from './mains.ts';

const PORT = Number(process.env.PORT) || 3000;
const publicDir = join(import.meta.dirname, "public");

type UserRow = {
  id: number;
  User_name: string | null;
  DOB: Date | string | null;
  "Mobile no": bigint | number | string | null;
};

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

const pages: Record<string, string> = {
  "/": "index.html",
  "/current-affairs": "current-affairs.html",
  "/login": "login.html",
  "/signup": "signup.html",
  "/home": "home.html",
  "/analytics": "performance.html",
  "/performance": "performance.html",
  "/test": "home.html",
  "/study": "home.html",
  "/faculty": "faculty.html",
  "/records": "records.html",
  "/answer-writing": "answer-writing.html",
  "/mains": "mains.html",
  "/mains/": "mains.html",
  "/mains/my-answers": "mains-answers.html",
  "/mains/my-answers/": "mains-answers.html",
  "/break": "break.html",
};

const answerReviews = new Map<number, number>();
function readAnswerJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0, exceeded = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 17 * 1024 * 1024) {
        if (!exceeded) reject(new ReviewError('Keep uploads together under 12 MB.', 413));
        exceeded = true; chunks.length = 0;
      } else if (!exceeded) chunks.push(chunk);
    });
    req.on('end', () => {
      if (exceeded) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new ReviewError('Invalid submission. Please retry.')); }
    });
    req.on('error', reject);
    req.on('aborted', () => reject(new ReviewError('Upload interrupted.')));
  });
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  type = "application/json; charset=utf-8",
  extraHeaders: Record<string, string | string[]> = {}
) {
  const payload = Buffer.isBuffer(body) || typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...extraHeaders });
  res.end(payload);
}

function redirect(res: ServerResponse, location: string, extraHeaders: Record<string, string | string[]> = {}) {
  res.writeHead(302, { Location: location, ...extraHeaders });
  res.end();
}

function readJson(req: IncomingMessage, maxBytes = Infinity): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size=0, exceeded=false;
    req.on("data", (chunk: Buffer) => {
      size+=chunk.length;
      if(size>maxBytes) { if(!exceeded) reject(new SyllabusError('Request is too large.',413));exceeded=true;chunks.length=0; }
      else if(!exceeded) chunks.push(chunk);
    });
    req.on("end", () => {
      if(exceeded) return;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function asObject(body: unknown) {
  if (!body || typeof body !== "object") throw new Error("Request body must be an object");
  return body as Record<string, unknown>;
}

function formatUser(row: UserRow) {
  const dob = row.DOB
    ? row.DOB instanceof Date
      ? row.DOB.toISOString().slice(0, 10)
      : String(row.DOB).slice(0, 10)
    : null;
  return {
    id: row.id,
    user_name: row.User_name,
    dob,
    mobile_no: row["Mobile no"] == null ? null : String(row["Mobile no"]),
  };
}

function parseUserDetails(body: unknown) {
  const input = asObject(body);
  const userName = String(input.user_name ?? "").trim();
  const dob = String(input.dob ?? "").trim();
  const mobileRaw = String(input.mobile_no ?? "").trim();

  if (!userName) throw new Error("Name is required");
  if (userName.length > 120) throw new Error("Name is too long");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new Error("Date of birth is required");
  if (!/^\d{10}$/.test(mobileRaw)) throw new Error("Mobile number must be 10 digits");

  return { userName, dob, mobile: Number(mobileRaw) };
}

function parseSignup(body: unknown) {
  const input = asObject(body);
  const name = String(input.name ?? "").trim();
  const mobileNo = String(input.mobile_no ?? "").trim();
  const email = String(input.email ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");

  if (name.length < 2) throw new Error("Name is required");
  if (name.length > 120) throw new Error("Name is too long");
  if (!/^\d{10}$/.test(mobileNo)) throw new Error("Mobile number must be 10 digits");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email id");
  if (password.length < 8) throw new Error("Password must be at least 8 characters");

  return { name, mobileNo, email, password };
}

function parseLogin(body: unknown) {
  const input = asObject(body);
  const identifier = String(input.email ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  if (!identifier || !password) throw new Error("Email or username and password are required");
  return { identifier, password };
}

async function requireAccount(req: IncomingMessage, res: ServerResponse) {
  const account = await getAccountFromRequest(req);
  if (!account) {
    send(res, 401, { error: "Please sign in" });
    return null;
  }
  return account;
}

async function requireFaculty(req: IncomingMessage, res: ServerResponse) {
  const account = await requireAccount(req, res);
  if (!account) return null;
  if (!isStaff(account.role)) {
    send(res, 403, { error: "Faculty or admin access only" });
    return null;
  }
  return account;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    // Gate both page aliases and direct HTML URLs before serving files or API data.
    if (staffOnlyRoute(req.method ?? 'GET', url.pathname, url.searchParams)) {
      if (!(await requireFaculty(req, res))) return;
    }
    if (req.method === 'GET' && ['/api/syllabus-tree','/api/syllabus-tags'].includes(url.pathname)) {
      if (!(await requireAccount(req,res))) return;
      try {
        if(url.pathname==='/api/syllabus-tree') send(res,200,await getSyllabusTree(url.searchParams.get('exam')));
        else send(res,200,{tags:Object.fromEntries(await contentSyllabusTags(url.searchParams.get('kind')??'',url.searchParams.getAll('id')))});
      } catch(error) {
        if(error instanceof SyllabusError) send(res,error.status,{error:error.message});
        else throw error;
      }
      return;
    }

    const publicSubject = url.pathname.match(/^\/api\/subjects\/([a-z][a-z0-9-]*)$/);
    if(req.method==='GET'&&publicSubject) {
      try { send(res,200,await getSubjectPage(publicSubject[1])); }
      catch(error) { if(error instanceof SubjectPageError)send(res,error.status,{error:error.message});else throw error; }
      return;
    }

    const subjectProgress = url.pathname.match(/^\/api\/subjects\/([a-z][a-z0-9-]*)\/progress$/);
    if(subjectProgress&&(req.method==='GET'||req.method==='PUT')) {
      const account=await requireAccount(req,res);
      if(!account)return;
      try {
        if(req.method==='GET')send(res,200,await getSubjectProgress(account.id,subjectProgress[1]));
        else {
          const body=asObject(await readJson(req,65536));
          send(res,200,await setSubjectTopicProgress(account.id,subjectProgress[1],body.topic_id as string,body.completed as boolean));
        }
      } catch(error) { if(error instanceof SubjectPageError)send(res,error.status,{error:error.message});else throw error; }
      return;
    }

    if (url.pathname.startsWith('/api/mains/')) {
      try {
        const path = url.pathname;
        const origin = req.headers.origin;
        if (req.method === 'POST' && origin && (!URL.canParse(origin) || new URL(origin).host !== url.host)) {
          throw new MainsError('Please submit from this website.', 403);
        }
        const feedback = path.match(/^\/api\/mains\/answers\/([^/]+)\/feedback$/);
        if (req.method === 'GET' && path === '/api/mains/daily') {
          const account = await getAccountFromRequest(req);
          send(res, 200, { question: publicMainsQuestion(), signedIn: Boolean(account), feedbackEnabled: Boolean(account) && mainsFeedbackEnabled() });
        } else if (req.method === 'POST' && path === '/api/mains/answers') {
          const account = await getAccountFromRequest(req);
          let input: Record<string, unknown>;
          try { input = asObject(await readJson(req, 131072)); }
          catch (error) {
            if (error instanceof SyllabusError) throw error;
            throw new MainsError('Invalid submission.');
          }
          send(res, 200, await submitMainsAnswer(account?.id, input));
        } else if (req.method === 'GET' && path === '/api/mains/answers') {
          const account = await requireAccount(req, res);
          if (!account) return;
          const offset = Number(url.searchParams.get('offset') || 0);
          if (!Number.isSafeInteger(offset) || offset < 0) throw new MainsError('Invalid page.');
          send(res, 200, await listMainsAnswers(account.id, offset));
        } else if (req.method === 'POST' && feedback && isAnswerId(feedback[1])) {
          const account = await requireAccount(req, res);
          if (!account) return;
          send(res, 200, await getMainsFeedback(account.id, feedback[1]));
        } else {
          send(res, 404, { error: 'Not found' });
        }
      } catch (error) {
        if (error instanceof MainsError || error instanceof SyllabusError) send(res, error.status, { error: error.message });
        else throw error;
      }
      return;
    }

    if (url.pathname === '/api/planner' || url.pathname.startsWith('/api/planner/')) {
      const account = await requireAccount(req,res);
      if (!account) return;
      if(req.headers['x-planner-account']&&req.headers['x-planner-account']!==String(account.id)) {
        send(res,409,{error:'The signed-in account changed. Sign in again to sync your planner.'});
        return;
      }
      try {
        if(req.method==='GET') send(res,200,await plannerRead(account.id,url.pathname));
        else if(['POST','PATCH','PUT','DELETE'].includes(req.method??'')) {
          const body=asObject(await readJson(req,65536));
          send(res,200,await plannerMutation(account.id,req.method!,url.pathname,body));
        } else send(res,405,{error:'Planner operation not supported.'});
      } catch(error) {
        send(res,error instanceof PlannerError || error instanceof SyllabusError?error.status:503,{error:error instanceof PlannerError || error instanceof SyllabusError?error.message:'Planner could not sync. Your changes remain queued; please retry.'});
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/google") {
      if (!googleConfigured()) {
        redirect(res, "/?error=google-not-configured");
        return;
      }
      const { state, header } = createGoogleState();
      redirect(res, googleAuthUrl(state), { "Set-Cookie": header });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/google/callback") {
      const err = url.searchParams.get("error");
      const code = url.searchParams.get("code") ?? "";
      const state = url.searchParams.get("state") ?? "";
      if (err || !googleConfigured() || !code || !validGoogleState(req, state)) {
        const reason = err ? "google-denied" : "google-failed";
        redirect(res, `/?error=${reason}`, { "Set-Cookie": clearGoogleStateCookie() });
        return;
      }
      try {
        const profile = await exchangeGoogleCode(code);
        if (profile.email_verified === false) {
          redirect(res, "/?error=google-unverified", { "Set-Cookie": clearGoogleStateCookie() });
          return;
        }
        const account = await upsertGoogleAccount(profile);
        const token = await createSession(account.id);
        redirect(res, "/home", {
          "Set-Cookie": [sessionCookie(token, 7 * 24 * 60 * 60), clearGoogleStateCookie()],
        });
      } catch (oauthErr) {
        console.error(oauthErr);
        redirect(res, "/?error=google-failed", { "Set-Cookie": clearGoogleStateCookie() });
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/signup") {
      try {
        const { name, mobileNo, email, password } = parseSignup(await readJson(req));
        const passwordHash = await hashPassword(password);
        const [account] = await sql<Array<{ id: number; name: string; email: string; mobile_no: string; role: 'student' }>>`
          INSERT INTO accounts (name, mobile_no, email, password_hash)
          VALUES (${name}, ${mobileNo}, ${email}, ${passwordHash})
          RETURNING id, name, email, mobile_no, role
        `;
        const token = await createSession(account.id);
        send(res, 201, { account: publicAccount(account) }, undefined, {
          "Set-Cookie": sessionCookie(token, 7 * 24 * 60 * 60),
        });
      } catch (err) {
        const code = err && typeof err === "object" && "code" in err ? String(err.code) : "";
        const message =
          code === "23505"
            ? "This email is already registered. Please sign in."
            : err instanceof Error
              ? err.message
              : "Could not create account";
        send(res, 400, { error: message });
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/login") {
      try {
        const { identifier, password } = parseLogin(await readJson(req));
        const emailLogin = identifier.includes("@");
        const match = emailLogin ? sql`email = ${identifier}` : sql`lower(name) = ${identifier}`;
        const matches = await sql<Array<{ id: number; name: string; email: string; mobile_no: string | null; password_hash: string | null; role: import('./roles.ts').AccountRole }>>`
          SELECT id, name, email, mobile_no, password_hash, role
          FROM accounts
          WHERE ${match}
          LIMIT 2
        `;
        // Signup names are not unique. Accounts with matching names can always use email.
        const account = matches.length === 1 ? matches[0] : undefined;
        if (!account?.password_hash) {
          send(res, 401, {
            error: account && emailLogin ? "This account uses Google. Please sign in with Google." : "Invalid sign-in details. Try your account email and password.",
          });
          return;
        }
        if (!(await verifyPassword(password, account.password_hash))) {
          send(res, 401, { error: "Invalid sign-in details. Try your account email and password." });
          return;
        }
        const token = await createSession(account.id);
        send(res, 200, { account: publicAccount(account) }, undefined, {
          "Set-Cookie": sessionCookie(token, 7 * 24 * 60 * 60),
        });
      } catch (err) {
        send(res, 400, { error: err instanceof Error ? err.message : "Could not sign in" });
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/logout") {
      const cookie = await destroySession(req);
      send(res, 200, { ok: true }, undefined, { "Set-Cookie": cookie });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/me") {
      const account = await getAccountFromRequest(req);
      if (!account) {
        send(res, 401, { error: "Please sign in" });
        return;
      }
      send(res, 200, { account: publicAccount(account) });
      return;
    }

    const landingHeadlines = url.pathname === "/api/current-affairs/headlines";
    const affairsCards = url.pathname === "/api/current-affairs/cards";
    if (req.method === "GET" && (landingHeadlines || affairsCards || url.pathname === "/api/current-affairs/archive")) {
      if (!landingHeadlines && !affairsCards && !(await requireAccount(req, res))) return;
      const saved = loadSavedCurrentAffairs().catch(error => {
        console.error("Could not read saved current affairs.", error);
        return [];
      });
      const archive = await getCurrentAffairsArchive(saved);
      if (affairsCards) {
        const items = archive.months.flatMap(month => month.items.map(issue => {
          const { id, title, url, published, source } = issue;
          return { id, title, url, published, source, ...currentAffairsCardFields(issue) };
        }));
        send(res, 200, { items, digestIds: archive.digest.ids },
          "application/json; charset=utf-8", { "Cache-Control": "public, max-age=300, stale-while-revalidate=600" });
      } else if (landingHeadlines) {
        const byId = new Map(archive.months.flatMap(month => month.items).map(issue => [issue.id, issue]));
        const items = archive.digest.ids.map(id => {
          const { title, published } = byId.get(id)!;
          return { title, published };
        });
        send(res, 200, { items }, "application/json; charset=utf-8", {
          "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
        });
      } else {
        send(res, 200, archive);
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/current-affairs") {
      if (!(await requireAccount(req, res))) return;
      const payload = await getCurrentAffairs();
      send(res, 200, {
        items: payload.items,
        sources: payload.sources,
        updatedAt: payload.at,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/editorials") {
      if (!(await requireAccount(req, res))) return;
      send(res, 200, await getEditorialCatalog());
      return;
    }

    const editorialMatch = url.pathname.match(/^\/api\/editorials\/([a-f0-9]{20})\/analysis$/);
    if (req.method === "POST" && editorialMatch) {
      if (!(await requireAccount(req, res))) return;
      try {
        send(res, 200, { analysis: await getEditorialAnalysis(editorialMatch[1]) });
      } catch (error) {
        send(res, error instanceof EditorialError ? error.status : 503, {
          error: error instanceof EditorialError ? error.message : "Could not load this study note. Please try again.",
        });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/quiz") {
      if (!(await requireAccount(req, res))) return;
      try {
        const stage = url.searchParams.get("stage");
        send(res, 200, stage ? startTest(stage, url.searchParams.get("testId") ?? "", url.searchParams.get("subject") ?? "") : startQuiz(url.searchParams.get("subject") ?? ""));
      } catch (err) {
        send(res, 400, { error: err instanceof Error ? err.message : "Could not start quiz" });
      }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/quiz") {
      const account = await requireAccount(req, res);
      if (!account) return;
      try {
        const body = asObject(await readJson(req));
        const subject = String(body.subject ?? "");
        const answers =
          body.answers && typeof body.answers === "object" && !Array.isArray(body.answers)
            ? (body.answers as Record<string, number>)
            : {};
        const timings = body.timings && typeof body.timings === "object" && !Array.isArray(body.timings) ? body.timings as Record<string, number> : {};
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : undefined;
        if (body.stage === "prelims" || body.stage === "mains") {
          const responses = body.responses && typeof body.responses === "object" && !Array.isArray(body.responses) ? body.responses as Record<string, string> : {};
          const awarded = body.awarded && typeof body.awarded === "object" && !Array.isArray(body.awarded) ? body.awarded as Record<string, number> : {};
          const graded = gradeTest(String(body.stage), String(body.testId ?? ""), subject, ids ?? [], answers, responses, awarded);
          const attemptId = await saveAttempt(account.id, subject as any, graded.correct, graded.total, graded.results, graded.stage, graded.testId, graded.score, graded.maxScore, timings);
          const tracker = await getTracker(account.id);
          send(res, 200, { ...graded, attemptId, tracker });
          return;
        }
        const sample = body.testId === "sample-prelims";
        const graded = sample ? gradeSamplePrelims(answers) : gradeQuiz(subject, answers, ids);
        if (!isQuizSubject(graded.subject)) throw new Error("Unknown subject");
        const attemptId = await saveAttempt(account.id, graded.subject, graded.correct, graded.total, graded.results, undefined, sample ? "sample-prelims" : undefined, undefined, undefined, timings);
        const tracker = await getTracker(account.id);
        send(res, 200, { ...graded, attemptId, tracker });
      } catch (err) {
        send(res, 400, { error: err instanceof Error ? err.message : "Could not submit quiz" });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/quiz/performance") {
      const account = await requireAccount(req, res);
      if (!account) return;
      const subject = url.searchParams.get("subject") || "all";
      const days = Number(url.searchParams.get("days"));
      send(res, 200, await getPerformance(account.id, subject, [7,30,90].includes(days) ? days : 0));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/quiz/tracker") {
      const account = await requireAccount(req, res);
      if (!account) return;
      send(res, 200, await getTracker(account.id));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/quiz/attempts") {
      const account = await requireAccount(req, res);
      if (!account) return;
      const rows = await listAttempts(account.id);
      send(res, 200, {
        attempts: rows.map((row) => ({
          id: row.id,
          subject: row.subject,
          title: subjectLabel(row.subject),
          stage: row.stage,
          testId: row.test_id,
          correct: row.correct,
          total: row.total,
          score: Number(row.score),
          maxScore: Number(row.max_score),
          created_at: row.created_at,
        })),
      });
      return;
    }

    const attemptMatch = url.pathname.match(/^\/api\/quiz\/attempts\/(\d+)$/);
    if (req.method === "GET" && attemptMatch) {
      const account = await requireAccount(req, res);
      if (!account) return;
      const attempt = await getAttempt(account.id, Number(attemptMatch[1]));
      if (!attempt) {
        send(res, 404, { error: "Attempt not found" });
        return;
      }
      send(res, 200, attempt);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/faculty/claim") {
      const account = await requireFaculty(req, res);
      if (!account) return;
      try {
        const body = asObject(await readJson(req));
        await promoteToFaculty(account.id, String(body.code ?? "").trim());
        send(res, 200, { ok: true, role: account.role });
      } catch (err) {
        send(res, 400, { error: err instanceof Error ? err.message : "Could not claim faculty" });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/materials") {
      if (!(await requireAccount(req, res))) return;
      const subject = url.searchParams.get("subject") ?? undefined;
      const mine = url.searchParams.get("mine") === "1";
      if (mine) {
        const account = await requireFaculty(req, res);
        if (!account) return;
        send(res, 200, { materials: await listFacultyMaterials(account.id) });
        return;
      }
      send(res, 200, { materials: await listPublishedMaterials(subject) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/materials") {
      const account = await requireFaculty(req, res);
      if (!account) return;
      try {
        const body = asObject(await readJson(req));
        const subject = String(body.subject ?? "");
        const title = String(body.title ?? "").trim();
        const text = String(body.body ?? "").trim();
        const classTag = String(body.class_tag ?? "").trim() || null;
        if (!title || title.length > 200) throw new Error("Title is required");
        if (text.length < 20) throw new Error("Write at least 20 characters of material");
        const allowed = ["current", "history", "geography", "polity", "economy", "science", "environment", "ethics"];
        if (!allowed.includes(subject)) throw new Error("Pick a valid subject");
        const id = await addMaterial(account.id, subject, title, text, classTag, await validateSyllabusTag(body.syllabus_node_id));
        send(res, 201, { id });
      } catch (err) {
        send(res, 400, { error: err instanceof Error ? err.message : "Could not publish" });
      }
      return;
    }

    const materialMatch = url.pathname.match(/^\/api\/materials\/(\d+)$/);
    if (req.method === "DELETE" && materialMatch) {
      const account = await requireFaculty(req, res);
      if (!account) return;
      const removed = await deleteMaterial(account.id, Number(materialMatch[1]));
      if (!removed) {
        send(res, 404, { error: "Material not found" });
        return;
      }
      send(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/users") {
      if (!(await requireFaculty(req, res))) return;
      const rows = await sql<UserRow[]>`
        SELECT id, "User_name", "DOB", "Mobile no"
        FROM user_details
        ORDER BY id DESC
      `;
      send(res, 200, { users: rows.map(formatUser) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/users") {
      if (!(await requireFaculty(req, res))) return;
      try {
        const { userName, dob, mobile } = parseUserDetails(await readJson(req));
        const [row] = await sql<UserRow[]>`
          INSERT INTO user_details ("User_name", "DOB", "Mobile no")
          VALUES (${userName}, ${dob}, ${mobile})
          RETURNING id, "User_name", "DOB", "Mobile no"
        `;
        send(res, 201, { user: formatUser(row) });
      } catch (err) {
        send(res, 400, { error: err instanceof Error ? err.message : "Invalid input" });
      }
      return;
    }

    if (req.method === "GET" && /^\/api\/editorials\/[a-f0-9]{20}\/diagram$/.test(url.pathname)) {
      if (!(await requireAccount(req,res))) return;
      const id=url.pathname.split('/')[3];
      const expected=await getEditorialDiagramKey(id);
      if(!expected){send(res,404,{error:'Diagram not found'});return;}
      try {
        res.writeHead(302,{Location:await signedGetUrl(expected), 'Cache-Control':'no-store'});res.end();
      } catch {
        res.writeHead(302,{Location:`/editorial-diagrams/${id}.svg`});res.end();
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/survey/files") {
      if (!(await requireAccount(req, res))) return;
      try {
        const [fullPdf, highlightsPdf] = await Promise.all([
          signedGetUrl(SURVEY_KEYS.fullPdf),
          signedGetUrl(SURVEY_KEYS.highlightsPdf),
        ]);
        send(res, 200, {
          source: "Ministry of Finance, Economic Survey 2025-26",
          official: "https://www.indiabudget.gov.in/economicsurvey/",
          files: [
            { id: "full", label: "Full Economic Survey PDF (S3)", url: fullPdf },
            { id: "highlights", label: "Highlights / infographics PDF (S3)", url: highlightsPdf },
          ],
        });
      } catch (err) {
        console.error(err);
        send(res, 503, {
          error: "Survey PDF is not on storage yet",
          official: "https://www.indiabudget.gov.in/economicsurvey/doc/echapter.pdf",
        });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/answer-review') {
      const account = await requireAccount(req, res);
      if (!account) return;
      if (req.headers.origin && new URL(req.headers.origin).host !== url.host) {
        send(res, 403, { error:'Please submit from this website.' }); return;
      }
      const now = Date.now();
      for (const [id, until] of answerReviews) if (until < now) answerReviews.delete(id);
      if (answerReviews.has(account.id)) { send(res, 429, { error:'Please wait before requesting another review.' }); return; }
      answerReviews.set(account.id, now + 120000);
      try {
        const input = parseAnswerInput(await readAnswerJson(req));
        const review = await reviewAnswer(input);
        send(res, 200, { review });
      } catch (error) {
        send(res, error instanceof ReviewError ? error.status : 502, { error: error instanceof ReviewError ? error.message : 'The review timed out or could not connect. Please retry.' });
      } finally { answerReviews.set(account.id, Date.now() + 10000); }
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/chat") {
      if (!(await requireAccount(req, res))) return;
      try {
        const body = asObject(await readJson(req));
        const message = String(body.message ?? "");
        const history = Array.isArray(body.history)
          ? body.history
              .filter((item) => item && typeof item === "object")
              .map((item) => {
                const row = item as Record<string, unknown>;
                const role: "assistant" | "user" = row.role === "assistant" ? "assistant" : "user";
                return { role, content: String(row.content ?? "") };
              })
          : [];
        const reply = await answerChat(history, message);
        send(res, 200, { reply });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Could not answer";
        const status = message.includes("not configured") ? 503 : 400;
        send(res, status, { error: message });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/health") {
      send(res, 200, { ok: true });
      return;
    }

    if ((req.method === "GET" || req.method === "HEAD") &&
        /^\/(?:syllabus|planner|library)(?:\.html)?\/?$/i.test(url.pathname)) {
      redirect(res, "/home");
      return;
    }

    if (req.method === "GET") {
      const dailyAffairs = url.pathname.match(/^\/current-affairs\/(\d{4}-\d{2}-\d{2})\/?$/);
      if (url.pathname.startsWith('/current-affairs/') && url.pathname !== '/current-affairs/' && !dailyAffairs) {
        send(res, 404, { error: "Not found" });
        return;
      }
      const subjectPage=url.pathname.match(/^\/subjects\/([a-z][a-z0-9-]*)\/?$/);
      if(url.pathname.startsWith('/subjects/')&&!subjectPage) {
        send(res,404,{error:'Not found'});
        return;
      }
      const dailyDate = dailyAffairs ? new Date(`${dailyAffairs[1]}T12:00:00Z`) : null;
      if (dailyAffairs && (!Number.isFinite(dailyDate!.getTime()) || dailyDate!.toISOString().slice(0,10) !== dailyAffairs[1])) {
        send(res, 404, { error: "Not found" });
        return;
      }
      const page = dailyAffairs || url.pathname === '/current-affairs/' ? "current-affairs.html" :
        subjectPage ? "subject.html" : pages[url.pathname];
      const filePath = page
        ? join(publicDir, page)
        : join(publicDir, url.pathname);
      if (!filePath.startsWith(publicDir)) {
        send(res, 403, { error: "Forbidden" });
        return;
      }
      try {
        const data = await readFile(filePath);
        send(res, 200, data, mime[extname(filePath)] ?? "application/octet-stream");
      } catch {
        send(res, 404, { error: "Not found" });
      }
      return;
    }

    send(res, 405, { error: "Method not allowed" });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: "Server error" });
  }
});

await ensureAuthTables();
await ensureCurrentAffairsTable();

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Crack IAS listening on port ${PORT}`);
  if (process.env.NODE_ENV === "production") {
    const collect = () => {
      void collectCurrentAffairs().catch(error => console.error("Current affairs collection failed.", error));
    };
    collect();
    const timer = setInterval(collect, 60 * 60 * 1000);
    timer.unref();
    server.once("close", () => clearInterval(timer));
  }
});
