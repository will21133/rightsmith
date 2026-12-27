// Signs that a file was made with generative AI: what programs write into their own files.
// Their absence proves nothing: most tools can leave them out and most websites remove them.
import type { Facts } from './util.ts';

const TOOLS: [RegExp, string][] = [
  [/midjourney/i, 'Midjourney'],
  [/dall[·\-\s]?e|gpt-image|chatgpt|openai/i, 'OpenAI'],
  [/stable[\s-]?diffusion|sdxl|automatic1111/i, 'Stable Diffusion'],
  [/comfyui/i, 'ComfyUI'],
  [/novelai/i, 'NovelAI'],
  [/invokeai/i, 'InvokeAI'],
  [/adobe firefly|\bfirefly\b/i, 'Adobe Firefly'],
  [/\bimagen\b|google ai|gemini|nano banana|\bveo\b/i, 'Google AI'],
  [/leonardo\.ai/i, 'Leonardo.Ai'],
  [/ideogram/i, 'Ideogram'],
  [/\bflux[.\s-]?1|black forest labs|flux\.2/i, 'FLUX'],
  [/\bsuno\b/i, 'Suno'],
  [/\budio\b/i, 'Udio'],
  [/elevenlabs/i, 'ElevenLabs'],
  [/stable audio/i, 'Stable Audio'],
  [/seedream|doubao|豆包|即梦|jimeng/i, '即梦 / 豆包'],
  [/tongyi|wanx|通义/i, '通义'],
  [/kling|可灵/i, '可灵'],
  [/hunyuan|混元/i, '混元'],
  [/meshy/i, 'Meshy'],
  [/tripo3d|tripo ai/i, 'Tripo'],
];
/** Name of the AI tool that a text names, if any. */
export const aiTool = (s: string): string | undefined => TOOLS.find(([re]) => re.test(s))?.[1];

/** One line about how the file was made, from any field of the file that may name a tool. */
export function noteTool(f: Facts, value: string | undefined, from: string) {
  if (!value) return;
  const ai = aiTool(value);
  if (ai) f.add('ai', ai, from);
  else f.add('tool', value, from);
}

/** The label that China's rules of 2025 ask AI services to write into files: {"Label":"1","ContentProducer":…} */
export function chinaLabel(f: Facts, raw: string, from: string) {
  const s = raw.replace(/&quot;/g, '"').replace(/&#34;/g, '"');
  const label = s.match(/"Label"\s*:\s*"?([123])"?/)?.[1];
  if (!label) return;
  const who = s.match(/"ContentProducer"\s*:\s*"([^"]{1,200})"/)?.[1];
  f.add('ai', `${{ 1: 'AI-generated', 2: 'possibly AI-generated', 3: 'suspected AI-generated' }[label as '1' | '2' | '3']} (AIGC label${who ? `, ${who}` : ''})`, from);
}
