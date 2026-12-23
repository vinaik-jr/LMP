export const config = { path: '/api/analyze' };

export default async function handler(req) {
  const v = new URL(req.url).searchParams.get('v') || '';
  if (!/^[\w-]{11}$/.test(v)) return Response.json({ error: 'Invalid video link.' }, { status: 400 });
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const prompt = 'Make study notes from this lecture. Return JSON only: {"title":string,"summary":string,"keywords":[string],"topics":[{"time":"mm:ss","name":string,"notes":string}]}. Use simple English and only what the lecture covers.';
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(55000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ file_data: { file_uri: `https://www.youtube.com/watch?v=${v}` } }, { text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', mediaResolution: 'MEDIA_RESOLUTION_LOW', thinkingConfig: { thinkingLevel: 'low' } }
      })
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw new Error(`Google error ${r.status}: ${e.error?.message || 'no details'}`);
    }
    const d = await r.json();
    const out = JSON.parse(d.candidates[0].content.parts.map(p => p.text || '').join(''));
    const str = x => typeof x === 'string' && x.trim() !== '';
    if (!str(out.title) || !str(out.summary) || !Array.isArray(out.keywords) || !out.keywords.every(str) ||
        !Array.isArray(out.topics) || !out.topics.length || !out.topics.every(t => t && str(t.time) && str(t.name) && str(t.notes))) throw new Error();
    return Response.json(out, { headers: { 'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=2592000', 'Netlify-Vary': 'query=v' } });
  } catch (e) {
    console.error(e);
    const why = e.name === 'TimeoutError' ? 'Google took longer than 55 seconds.' : e.message || 'The AI reply was incomplete.';
    return Response.json({ error: `Could not analyse: ${why}` }, { status: 502 });
  }
}
