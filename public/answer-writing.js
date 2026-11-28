const $ = id => document.getElementById(id);
let previewUrls = [];
const status = (message, error = false) => { $('status').textContent = message; $('status').className = error ? 'error' : ''; };
function resetResult() { $('review-output').hidden = true; $('empty-review').hidden = false; }
const practiceQuestions = [
  { paper:'GS 2', topic:'Local government', marks:10, words:150, question:'How do local governments strengthen democracy in India? Explain the main challenges they face and suggest ways to improve their functioning.' },
  { paper:'GS 1', topic:'Women and society', marks:10, words:150, question:'How does women’s education contribute to social and economic development? Explain with examples.' },
  { paper:'GS 1', topic:'Urbanisation', marks:15, words:250, question:'Rapid urban growth puts pressure on housing, transport and basic services. Discuss these challenges and suggest steps to make Indian cities more inclusive.' },
  { paper:'GS 2', topic:'Health', marks:15, words:250, question:'Why is strong primary healthcare essential for India? Discuss the barriers to access in rural areas and suggest practical improvements.' },
  { paper:'GS 2', topic:'Governance', marks:10, words:150, question:'How can social audits improve transparency and public participation in government schemes? Explain their limitations.' },
  { paper:'GS 3', topic:'Agriculture', marks:15, words:250, question:'Small and marginal farmers face low incomes and high risks. Discuss the main reasons and suggest measures to make their livelihoods more secure.' },
  { paper:'GS 3', topic:'Climate and disasters', marks:15, words:250, question:'How does climate change increase the challenges of disaster management in India? Suggest measures to strengthen preparedness at the local level.' },
  { paper:'GS 4', topic:'Ethics in public service', marks:10, words:150, question:'Distinguish between integrity and impartiality in public service. Explain why both are necessary, using suitable examples.' },
  { paper:'Bihar', topic:'Flood management', marks:15, words:250, question:'Why do floods remain a recurring challenge in Bihar? Discuss their social and economic effects and suggest a long-term approach to reduce flood risk.' },
  { paper:'Bihar', topic:'Migration and jobs', marks:15, words:250, question:'Discuss the main causes and consequences of labour migration from Bihar. Suggest measures to expand local employment opportunities.' }
];
for (const [index, item] of practiceQuestions.entries()) {
  const option = document.createElement('option'); option.value = String(index);
  option.textContent = `${item.paper} · ${item.topic}`; $('practice-question').append(option);
}
const customQuestion = document.createElement('option'); customQuestion.value = 'custom'; customQuestion.textContent = 'Write my own question'; $('practice-question').append(customQuestion);
function selectPracticeQuestion() {
  const item = practiceQuestions[Number($('practice-question').value)];
  resetResult(); status('');
  if (!item || $('practice-question').value === 'custom') {
    $('question').value = ''; $('question-topic').textContent = 'Enter a question from your own practice material.'; $('question').focus(); return;
  }
  $('question').value = item.question; $('marks').value = String(item.marks); $('word-limit').value = item.words;
  $('question-topic').textContent = `${item.paper} · ${item.topic} · ${item.marks} marks · ${item.words} words · Original practice question`;
}
$('practice-question').addEventListener('change', selectPracticeQuestion);
$('question').addEventListener('input', () => { $('practice-question').value = 'custom'; $('question-topic').textContent = 'Your own question'; });
selectPracticeQuestion();
function validateFiles() {
  const files = [...$('pages').files];
  if (files.length > 3) throw Error('Choose up to three files.');
  if (files.reduce((sum, file) => sum + file.size, 0) > 12 * 1024 * 1024) throw Error('Keep all files together under 12 MB.');
  if (files.some(file => !['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type) || !file.size)) throw Error('Use a JPG, PNG, WebP or PDF file.');
  return files;
}
function showFiles() {
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = []; $('previews').replaceChildren(); $('clear-files').hidden = !$('pages').files.length;
  resetResult(); status('');
  try {
    for (const [index, file] of validateFiles().entries()) {
      const wrapper = document.createElement('div'); wrapper.className = 'file';
      if (file.type.startsWith('image/')) {
        const image = document.createElement('img'); image.src = URL.createObjectURL(file); previewUrls.push(image.src); image.alt = 'Answer page ' + (index + 1); wrapper.append(image);
      } else {
        const thumbnail = document.createElement('div'); thumbnail.className = 'pdf-thumb'; thumbnail.textContent = 'PDF'; wrapper.append(thumbnail);
      }
      const caption = document.createElement('p'); caption.textContent = `${index + 1}. ${file.name}`; wrapper.append(caption); $('previews').append(wrapper);
    }
  } catch (error) { status(error.message, true); }
}
$('pages').addEventListener('change', showFiles);
$('clear-files').onclick = () => { $('pages').value = ''; showFiles(); };
$('marks').onchange = () => { $('word-limit').value = $('marks').value === '10' ? 150 : $('marks').value === '15' ? 250 : 300; resetResult(); };
for (const id of ['question','answer','word-limit']) $(id).addEventListener('input', () => { resetResult(); status(''); });
function encode(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mimeType: file.type, data: String(reader.result).split(',')[1] });
    reader.onerror = () => reject(Error('Could not read a file. Please select it again.'));
    reader.readAsDataURL(file);
  });
}
function paragraph(parent, text, className = '') {
  const p = document.createElement('p'); p.className = 'prose ' + className; p.textContent = text; parent.append(p);
}
function render(review) {
  const output = $('review-output'); output.replaceChildren();
  paragraph(output, review.readability);
  if (review.readable) {
    paragraph(output, review.summary);
    for (const [key, title] of [['strengths','What you did well'],['improvements','How to improve'],['missingPoints','Points to add']]) {
      if (!review[key]?.length) continue;
      const heading = document.createElement('h3'); heading.textContent = title; output.append(heading);
      const list = document.createElement('ul');
      for (const text of review[key]) { const item = document.createElement('li'); item.textContent = text; list.append(item); }
      output.append(list);
    }
    const heading = document.createElement('h3'); heading.textContent = 'Suggested answer'; output.append(heading);
    paragraph(output, review.suggestedAnswer, 'suggested');
  }
  if (review.transcription) {
    const details = document.createElement('details'), summary = document.createElement('summary');
    summary.textContent = 'Check the text AI read'; details.append(summary); paragraph(details, review.transcription); output.append(details);
  }
  output.hidden = false; $('empty-review').hidden = true; $('review-title').focus();
}
$('review-form').onsubmit = async event => {
  event.preventDefault();
  let files;
  try { files = validateFiles(); if (!files.length && !$('answer').value.trim()) throw Error('Upload your handwritten answer or type an answer.'); }
  catch (error) { status(error.message, true); return; }
  const controls = [...$('review-form').querySelectorAll('input,select,textarea,button')];
  controls.forEach(control => control.disabled = true); $('review-panel').setAttribute('aria-busy','true');
  resetResult(); status('Reading your answer and preparing feedback. This may take a minute…');
  try {
    const payload = { question:$('question').value, answer:$('answer').value, marks:Number($('marks').value), wordLimit:Number($('word-limit').value), files:await Promise.all(files.map(encode)) };
    const response = await fetch('/api/answer-review', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload), signal:AbortSignal.timeout(110000) });
    if (response.status === 401) throw Error('Please sign in from Home, then return to review your answer.');
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Could not review this answer. Please retry.');
    render(data.review); status(data.review.readable ? 'Review ready. Compare the suggestions with your draft.' : 'Please upload a clearer copy for feedback.');
  } catch (error) { status(error.name === 'TimeoutError' ? 'The review took too long. Please retry.' : error.message || 'Could not connect. Your answer is still here; please retry.', true); }
  finally { controls.forEach(control => control.disabled = false); $('clear-files').hidden = !$('pages').files.length; $('review-panel').setAttribute('aria-busy','false'); }
};
