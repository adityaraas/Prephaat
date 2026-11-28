import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAnswerInput, parseReview, reviewAnswer, ReviewError } from '../answer-review.ts';

const base = { question:'Explain the role of local government in India.', answer:'Local governments deliver services and encourage participation.', marks:10, wordLimit:150, files:[] };
const goodReview = { readable:true, transcription:base.answer, readability:'The answer is clear.', summary:'Relevant but brief.', strengths:['Names two roles.'], improvements:['Explain each role with an example.'], missingPoints:['Constitutional status.'], suggestedAnswer:'Local governments bring democracy closer to citizens.' };

test('accepts typed answers and supported photo/PDF inputs', () => {
  assert.equal(parseAnswerInput(base).marks,10);
  for (const [mimeType, bytes] of [['image/jpeg',Buffer.from([255,216,255,224])],['image/png',Buffer.from([137,80,78,71,13,10,26,10])],['application/pdf',Buffer.from('%PDF-1.7')]] as const) {
    assert.equal(parseAnswerInput({...base,answer:'',files:[{mimeType,data:bytes.toString('base64')}]}).files.length,1);
  }
});
test('rejects missing work, invalid limits, too many files and disguised uploads', () => {
  for (const input of [{...base,answer:''},{...base,marks:100},{...base,wordLimit:10},{...base,question:'Why?'},{...base,files:[1,2,3,4]},{...base,files:[{mimeType:'image/png',data:Buffer.from('<script>').toString('base64')}]}]) assert.throws(() => parseAnswerInput(input),ReviewError);
});
test('rejects oversized uploads before contacting AI', () => {
  const bytes = Buffer.alloc(12*1024*1024+1); Buffer.from('%PDF-').copy(bytes);
  assert.throws(() => parseAnswerInput({...base,files:[{mimeType:'application/pdf',data:bytes.toString('base64')}]}), (error:unknown) => error instanceof ReviewError && error.status === 413);
});
test('validates model output and permits honest unreadable results', () => {
  assert.equal(parseReview(goodReview).readable,true);
  assert.equal(parseReview({...goodReview,readable:false,suggestedAnswer:'',strengths:[],improvements:[],missingPoints:[]}).readable,false);
  assert.throws(() => parseReview({...goodReview,strengths:'good'}),ReviewError);
  assert.throws(() => parseReview({}),ReviewError);
  assert.throws(() => parseReview({...goodReview,suggestedAnswer:''}),ReviewError);
});
test('sends images to Gemini, validates replies, and handles service failures', async () => {
  const originalFetch = globalThis.fetch, originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  try {
    globalThis.fetch = async (_url, options) => {
      const request = JSON.parse(String(options?.body));
      assert.equal(request.contents[0].parts[1].inlineData.mimeType,'image/jpeg');
      assert.equal(request.generationConfig.responseMimeType,'application/json');
      assert.ok(options?.signal);
      return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(goodReview)}]}}]}));
    };
    assert.equal((await reviewAnswer({...base,files:[{mimeType:'image/jpeg',data:'/9j/4A=='}]})).readable,true);
    globalThis.fetch = async () => new Response('{}',{status:429});
    await assert.rejects(reviewAnswer(base), (e:unknown) => e instanceof ReviewError && e.status === 429);
    globalThis.fetch = async () => new Response(JSON.stringify({candidates:[{finishReason:'MAX_TOKENS'}]}));
    await assert.rejects(reviewAnswer(base), /did not finish/);
    globalThis.fetch = async () => new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'not json'}]}}]}));
    await assert.rejects(reviewAnswer(base), /incomplete/);
  } finally { globalThis.fetch = originalFetch; if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey; }
});
