# Answer Writing

Open `/answer-writing` or choose **Answer Writing** from the home page's subject
and study tools menu. Students enter a question, marks and word limit, then
upload up to three JPG/PNG/WebP images or PDFs (12 MB combined). A typed answer
is also supported. The selected files appear in reading order before submission.

`POST /api/answer-review` requires an existing signed-in account. Requests are
limited in size and rate per account. Files are checked against their declared
formats. The server sends them directly to Gemini without persisting uploads or
reviews in this app. No storage bucket or database migration is needed.

Configure `GEMINI_API_KEY` (the app's existing Google key aliases also work).
`ANSWER_REVIEW_MODEL` defaults to `gemini-3.1-flash-lite` and is separate from
the older chat model setting. Keep the key on the server.

Feedback includes a transcription, readability note, strengths, specific
improvements, missing points and a suggested answer. Substantially unreadable
uploads request a clearer copy instead of presenting an invented assessment.
Suggested answers are practice guidance rather than official evaluation.

Run `npm run test:answer-writing` and `node node_modules/typescript/bin/tsc --noEmit`.
The automated tests mock the provider; a live image review was also checked
during implementation. Browser checks covered upload previews, review rendering,
error recovery and a 390 px mobile viewport.
