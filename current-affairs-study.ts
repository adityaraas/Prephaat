export type SyllabusLink = {paper:string;topic:string;relevance:string;subject?:string};
export type StudyIssue = {id:string;title:string;url:string;published:string;source:string;topics:string[];whyInNews:string;summary:string[];syllabus:SyllabusLink[];gsPaper?:'GS1'|'GS2'|'GS3'|'GS4'|'Prelims'|'Essay';subject?:string;whyMatters?:string;keywords?:string[];cardSummary?:string;kind?:string;priority?:number;syllabus_node_id?:string|null};
export type StudyArchive = {generatedAt:string;range:{start:string;end:string};selection:string;months:Array<{id:string;partial:boolean;items:StudyIssue[]}>;[key:string]:unknown};
const indiaCalendar = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
export const indiaDate = (date = new Date()) => indiaCalendar.format(date);

const paperNames = {
  GSI: 'GS1', GS1: 'GS1', GSII: 'GS2', GS2: 'GS2',
  GSIII: 'GS3', GS3: 'GS3', GSIV: 'GS4', GS4: 'GS4',
  PRELIMS: 'Prelims', ESSAY: 'Essay',
} as const;

export function currentAffairsCardFields(issue: StudyIssue) {
  const primary = issue.syllabus?.[0];
  const paper = (issue.gsPaper || primary?.paper || '').toUpperCase().replace(/\s+/g, '');
  const gsPaper = paperNames[paper as keyof typeof paperNames] ?? 'Prelims';
  const subject = issue.subject?.trim() || primary?.subject || issue.topics?.[0] || 'General Studies';
  const why = issue.whyMatters?.trim() || primary?.relevance ||
    `Use this story to revise ${subject} and connect it to the UPSC syllabus.`;
  const firstSentence = why.split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
  const whyMatters = /[.!?]$/.test(firstSentence) ? firstSentence : firstSentence + '.';
  const keywords = new Map<string, string>();
  for (const term of [...(issue.keywords ?? []), ...(issue.topics ?? []),
    ...(issue.syllabus ?? []).map(link => link.subject), ...(primary?.topic?.split(/,|\band\b|:/) ?? []),
    subject, gsPaper, issue.source]) {
    const value = term?.trim();
    if (value && !keywords.has(value.toLowerCase())) keywords.set(value.toLowerCase(), value);
  }
  return {
    gsPaper, subject, whyMatters,
    keywords: [...keywords.values()].slice(0, 3),
    cardSummary: issue.cardSummary?.trim() || issue.summary?.slice(0, 2).join(' ').trim() ||
      (issue.whyInNews === 'Read the source release for details of this development.' ? issue.title : issue.whyInNews) ||
      issue.title,
  };
}

const rules:Array<{re:RegExp;link:SyllabusLink}> = [
  {re:/constitution|supreme court|high court|parliament|federalism|electoral|election commission|judicial|governor|law commission|tribunal|judgment|judgement/i,link:{paper:'GS II',subject:'polity',topic:'Constitution, Parliament, judiciary and federal relations',relevance:'Connect the reported issue to institutional powers, constitutional checks, accountability and Centre-State relations. The syllabus connection is a study interpretation.'}},
  {re:/biodiversity|ramsar|wetland|pollution|\baqi\b|\bcaqm\b|stubble|carbon|climate|emission|mangrove|wildlife|forest conservation|renewable energy|solar energy|circular economy/i,link:{paper:'GS III',subject:'environment',topic:'Conservation, environmental pollution and climate change',relevance:'Revise the relevant environmental institutions, policy mechanisms and implementation challenges. Distinguish the specific reported development from wider conservation or climate objectives.'}},
  {re:/consumer price|\biip\b|inflation|monetary|\brbi\b|gross domestic|\bgdp\b|fiscal|\bgst\b|employment|labour code|industrial production|financial inclusion|export|trade agreement|food security|pulses|agricultur|infrastructure project|social security/i,link:{paper:'GS III',subject:'economy',topic:'Indian economy, employment, agriculture and inclusive growth',relevance:'Examine the economic mechanism, measurement concepts and distributional effects. Use dated statistics only with their reference period and provisional or final status.'}},
  {re:/genom|genetic|quantum|\bisro\b|satellite|space (?:mission|debris)|solar particle|nuclear reactor|criticality|artificial intelligence|biotechnology|synthetic biology|semiconductor|science.*innovation|research.*innovation|cybersecurity/i,link:{paper:'GS III',subject:'science',topic:'Science and technology: applications, indigenisation and emerging technologies',relevance:'Understand the scientific principle, potential applications, domestic capabilities and risks. Policy announcements and research possibilities are not evidence of completed deployment.'}},
  {re:/\bcyclone\b|landslide management|disaster risk reduction|disaster preparedness|earthquake early warning|glacial lake outburst/i,link:{paper:'GS III',subject:'geography',topic:'Disaster management and physical geography',relevance:'Locate the affected region and revise the physical hazard, exposure and preparedness measures.'}},
  {re:/\bbrics\b|\bsco\b|\bquad\b|bilateral|joint statement|united nations|strategic partnership|garuda shakti|foreign minister|international.*cooperation|india.indonesia|india.poland/i,link:{paper:'GS II',subject:'ir',topic:'Bilateral relations, international institutions and global groupings',relevance:'Map the countries or grouping, Indian interests and areas of cooperation. Separate joint declarations and diplomatic intentions from binding obligations or demonstrated outcomes.'}},
  {re:/manuscript|archaeolog|heritage conservation|cultural heritage|ancient monument|museum collection/i,link:{paper:'GS I',subject:'history',topic:'Indian culture: literature, art and heritage conservation',relevance:'Connect the development to preservation of tangible or documentary heritage, conservation methods and access to cultural knowledge. Identify the relevant institutions and source material.'}},
  {re:/\bcara\b|adoption|disability|divyang|social assistance|pension scheme|child protection|sanitation worker|public health|nutrition|education policy|vulnerable|legal metrology|consumer protection/i,link:{paper:'GS II',subject:'governance',topic:'Welfare schemes, vulnerable sections and public-service delivery',relevance:'Examine eligibility, implementing institutions, inclusion and service-delivery safeguards. Assess access and outcomes separately from announcements or administrative activity.'}},
  {re:/vigilance|anti.corruption|public integrity|probity|conflict of interest|ethical.*artificial intelligence/i,link:{paper:'GS IV',subject:'ethics',topic:'Probity in governance, integrity and accountability',relevance:'Use the reported context to examine ethical responsibility, transparency, conflicts of interest and practical safeguards. Avoid treating publicity or a campaign as proof of institutional integrity.'}},
  {re:/terroris|insurgency|border security|cybercrime|cyber crime|radicalisation|radicalization|organised crime/i,link:{paper:'GS III',subject:'security',topic:'Internal security, terrorism and organised crime',relevance:'Connect the reported issue with security institutions, preventive measures and coordination. Separate official statements and proposed responses from verified operational outcomes.'}},
];

export function syllabusFor(title:string, summary=''):SyllabusLink[] {
  if(/cricket|football|celebrity|box office|birthday greetings|pays floral tributes|special campaign|cleanliness drive|pending files|disposes of.*grievances|recruit.*station master|imposes monetary penalty|auction of government of india dated securities|inaugurates.*(?:pavilion|stall)|foundation day celebrations|organi[sz]es (?:a |series of )?workshops?\b|unearths .*\bfraud\b|transforming into a global .* powerhouse/i.test(title))return [];
  return rules.filter(rule=>rule.re.test(title+' '+summary)).map(rule=>({...rule.link})).slice(0,3);
}

const majorDevelopment = /cabinet approves|supreme court (?:rules|holds|strikes|upholds)|monetary policy committee|joint statement|(?:signs|ratifies|concludes) .*trade agreement|implementation of labour codes|constitutional amendment|delimitation bill|(?:passes|introduces) .* bill|production estimates|global .* report|launch(?:es)? .* satellite|new ramsar site/i;

export function upscPriority(issue: Pick<StudyIssue, 'title' | 'source' | 'syllabus'>) {
  const headlineMatch = syllabusFor(issue.title).length;
  return (majorDevelopment.test(issue.title) ? 5 : 0) + (headlineMatch ? 3 : 0)
    + Math.min(issue.syllabus.length, 2) + (/^(?:PIB|Press Information Bureau|Reserve Bank of India)$/.test(issue.source) ? 1 : 0);
}

export function storyKey(title: string) {
  return title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function sourceStoryKey(url: URL) {
  const host = url.hostname.replace(/^www\./, '');
  const releaseId = [...url.searchParams].find(([key]) => key.toLowerCase() === 'prid')?.[1];
  if (releaseId && (host === 'pib.gov.in' || host === 'rbi.org.in')) return host + ':' + releaseId;
  return host + url.pathname.replace(/\/$/, '');
}

export function dailyDigest(issues: StudyIssue[], today: string) {
  const cutoff = new Date(today + 'T00:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() - 6);
  const earliest = cutoff.toISOString().slice(0, 10);
  const eligible = issues.filter(issue => issue.published <= today && issue.published >= earliest &&
    (issue.kind !== 'Live source headline' || (issue.priority ?? 0) >= 4));
  const edition = eligible.reduce((latest, issue) => issue.published > latest ? issue.published : latest, '');
  const candidates = eligible.filter(issue => issue.published === edition)
    .sort((a, b) => upscPriority(b) - upscPriority(a) || a.title.localeCompare(b.title));
  const subjects = new Set<string>(), headlines = new Set<string>(), ranked: StudyIssue[] = [], remaining: StudyIssue[] = [];
  for (const issue of candidates) {
    const headline = storyKey(issue.title), subject = issue.syllabus[0]?.subject;
    if (!subject || headlines.has(headline)) continue;
    headlines.add(headline);
    if (subjects.has(subject)) remaining.push(issue);
    else {
      subjects.add(subject);
      ranked.push(issue);
    }
  }
  return {date: today, edition: edition || null, ids: [...ranked, ...remaining].slice(0, 6).map(issue => issue.id)};
}

export function mergeCurrentArchive(archive:StudyArchive, live:StudyIssue[], today=indiaDate(), checkedAt=new Date().toISOString(), liveAvailable=false) {
  const startDate=new Date(today+'T00:00:00Z');startDate.setUTCMonth(startDate.getUTCMonth()-18);
  const start=startDate.toISOString().slice(0,10),records=new Map<string,StudyIssue>();
  // Curated explanations take precedence over feed extracts for the same source URL.
  for(const item of [...live,...archive.months.flatMap(month=>month.items)]){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(item.published)||item.published<start||item.published>today||(!item.syllabus.length&&!item.gsPaper))continue;
    const parsedDate=new Date(item.published+'T00:00:00Z');if(!Number.isFinite(parsedDate.getTime())||parsedDate.toISOString().slice(0,10)!==item.published)continue;
    let url:URL;try{url=new URL(item.url);}catch{continue;}
    if(url.protocol!=='https:')continue;
    const key=sourceStoryKey(url);
    if(item.kind==='Live source headline'&&records.has(key))continue;
    records.set(key,item);
  }
  const months:StudyArchive['months']=[];
  for(let date=new Date(today.slice(0,7)+'-01T00:00:00Z');date.toISOString().slice(0,7)>=start.slice(0,7);date.setUTCMonth(date.getUTCMonth()-1)){
    const id=date.toISOString().slice(0,7);months.push({id,partial:id===today.slice(0,7)||id===start.slice(0,7),items:[...records.values()].filter(item=>item.published.startsWith(id)).sort((a,b)=>b.published.localeCompare(a.published)||a.title.localeCompare(b.title))});
  }
  const issues = [...records.values()];
  const latest=issues.map(item=>item.published).sort().at(-1)||null;
  return {...archive,range:{start,end:today},months,checkedAt,latestPublished:latest,liveAvailable,digest:dailyDigest(issues,today),selection:'Source-dated UPSC current affairs with syllabus connections.'};
}
