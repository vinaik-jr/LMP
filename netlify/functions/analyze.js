export const config = { path: '/api/analyze' };

export default async function handler(req) {
  const q = new URL(req.url).searchParams;
  const v = q.get('v') || '';
  const start = Math.max(0, parseInt(q.get('start')) || 0), end = parseInt(q.get('end')) || 0;
  if (!/^[\w-]{11}$/.test(v)) return Response.json({ error: 'Invalid video link.' }, { status: 400 });
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const prompt = 'You are making revision notes from this lecture video. Use ONLY what the teacher says or shows in the video. Never add your own facts, definitions or examples. Cover everything taught. Return JSON only: {"title":string,"summary":string,"definitions":[{"name":string,"text":string}],"concepts":[{"name":string,"text":string}],"examples":[{"name":string,"text":string}]}. summary: brief overview of what was taught. concepts: explain each one as the teacher did. examples: only examples actually given in the video, with their numbers and steps. If the video has no definitions or examples, return an empty list. Do not include timestamps. Use simple English. Be short but do not skip any concept. Also return "tables": [{"name":string,"columns":[string],"rows":[[string]]}] for every worked problem, account format or comparison shown in the video, with all figures exactly as shown; never fill a missing figure. In each concept add "photo": a 2-4 word image search term if a real photo or diagram would help, else "".';
  const topic = (q.get('topic') || '').slice(0, 120);
  const ask = topic ? `From this lecture, explain the concept "${topic}" in full detail, enough to write a 10-mark exam answer (about 500 words if the video covers that much). Use ONLY what the teacher says or shows; never add your own facts or examples. Return JSON only: {"sections":[{"name":string,"text":string}]}, in this order: Introduction, Meaning, Detailed explanation, Examples from the video, Conclusion. Leave out a section the video has nothing for. Use simple English.` : prompt;
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(55000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ file_data: { file_uri: `https://www.youtube.com/watch?v=${v}` }, ...(end > start && { video_metadata: { start_offset: `${start}s`, end_offset: `${end}s` } }) }, { text: ask }] }],
        generationConfig: { responseMimeType: 'application/json', mediaResolution: 'MEDIA_RESOLUTION_LOW', thinkingConfig: { thinkingLevel: 'low' } }
      })
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error(`Google error ${r.status}: ${e.error?.message || 'no details'}`);
    }
    const d = await r.json();
    const out = JSON.parse(d.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || 'null');
    if (!out) throw new Error();
    const str = x => typeof x === 'string' && x.trim() !== '';
    const headers = { 'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=2592000', 'Netlify-Vary': 'query=v|start|end|topic' };
    if (topic) {
      if (!Array.isArray(out.sections) || !out.sections.length || !out.sections.every(x => x && str(x.name) && str(x.text))) throw new Error();
      return Response.json(out, { headers });
    }
    const list = a => Array.isArray(a) && a.every(x => x && str(x.name) && str(x.text));
    if (!str(out.title) || !str(out.summary) || !list(out.definitions) || !list(out.concepts) || !list(out.examples) || !Array.isArray(out.tables) ||
        !out.tables.every(t => t && str(t.name) && Array.isArray(t.columns) && Array.isArray(t.rows) && t.rows.every(Array.isArray))) throw new Error();
    return Response.json(out, { headers });
  } catch (e) {
    console.error(e);
    const why = e.name === 'TimeoutError' ? 'Google took longer than 55 seconds.' : (e.name !== 'SyntaxError' && e.message) || 'The AI reply was incomplete.';
    return Response.json({ error: `Could not analyse: ${why}` }, { status: 502 });
  }
}
