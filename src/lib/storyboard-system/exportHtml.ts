import { parseStoryboardContent, type StoryboardContent } from './schema';

export function renderStoryboardHtml(
  input: StoryboardContent,
  options: {
    assetDataUrls?: ReadonlyMap<string, string>;
    characterDataUrls?: ReadonlyMap<string, string>;
  } = {},
): string {
  const board = parseStoryboardContent(input);
  const assetDataUrls = options.assetDataUrls ?? new Map<string, string>();
  const playerBoard = {
    ...board,
    characters: board.characters.map((character) => ({
      ...character,
      reference: character.reference || character.scriptCharacterId
        ? {
          ...character.reference,
          dataUrl: options.characterDataUrls?.get(character.id)
            ?? (character.reference ? assetDataUrls.get(character.reference.path) : null)
            ?? null,
        }
        : undefined,
    })),
    shots: board.shots.map((shot) => ({
      ...shot,
      artwork: shot.artwork
        ? { ...shot.artwork, dataUrl: assetDataUrls.get(shot.artwork.path) ?? null }
        : undefined,
      backdrop: shot.backdrop
        ? { ...shot.backdrop, dataUrl: assetDataUrls.get(shot.backdrop.path) ?? null }
        : undefined,
    })),
  };
  const json = JSON.stringify(playerBoard).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Storyboard preview</title><style>
*{box-sizing:border-box}body{margin:0;background:#132133;color:#fff;font:16px system-ui}main{overflow:hidden;position:relative;min-height:310px;height:100vh;background:#14243b}.world{position:absolute;inset:-12%;background:linear-gradient(155deg,var(--sky),#263c56 58%,#101a29);transform-origin:50% 40%}#art{width:100%;height:100%;object-fit:cover;image-rendering:pixelated}.actors{position:absolute;left:14px;right:14px;bottom:calc(100% + 8px);display:flex;align-items:flex-end;justify-content:space-between;pointer-events:none}.actors img{max-width:22%;max-height:240px;object-fit:contain;image-rendering:pixelated;filter:drop-shadow(0 8px 8px #0008)}.missing{position:absolute;inset:42% 0 auto;text-align:center;color:#c5d5e2}.top,.dialog{position:absolute;left:5%;right:5%}.top{top:6%;font-size:13px}.dialog{bottom:7%;background:#101925e8;padding:14px;border:1px solid #ffffff1c;border-radius:8px;backdrop-filter:blur(6px)}p{white-space:pre-wrap}button{background:#f2f7ff;color:#132133;border:0;border-radius:5px;margin:5px 6px 0 0;padding:7px 12px;cursor:pointer}@keyframes push{to{transform:scale(1.2)}}@keyframes pull{from{transform:scale(1.2)}}@keyframes left{to{transform:translateX(-8%)}}@keyframes right{to{transform:translateX(8%)}}@keyframes up{to{transform:translateY(-7%)}}@keyframes fade{from{opacity:0}}@keyframes enter{from{opacity:0;translate:10% 0}}@keyframes shake{25%,75%{transform:translateX(-5px)}50%{transform:translateX(5px)}}@keyframes dark{to{background:#000d}}.veil{position:absolute;inset:0;pointer-events:none}@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}</style><main id="stage"><div class="world" id="world"><img id="art" alt=""><span class="missing" id="missing">Scene artwork has not been generated</span></div><div class="veil" id="veil"></div><div class="top" id="scene"></div><div class="dialog"><div class="actors" id="actors"></div><b id="speaker"></b><p id="line"></p><div id="choices"></div></div></main><script>
const board=${json};document.title=board.name;const shots=new Map(board.shots.map(s=>[s.id,s]));const characters=new Map(board.characters.map(c=>[c.id,c]));const el=id=>document.getElementById(id);const motion=matchMedia('(prefers-reduced-motion: reduce)');const camera={'static':'','push-in':'push','pull-back':'pull','pan-left':'left','pan-right':'right','tilt-up':'up'};let timer;
function button(text,fn){const b=document.createElement('button');b.textContent=text;b.onclick=fn;el('choices').append(b)}
function finish(){clearTimeout(timer);el('choices').replaceChildren();el('speaker').textContent='Playback complete';if(board.shots.length)button('Replay',()=>play(board.shots[0].id))}
function play(id){clearTimeout(timer);const s=shots.get(id);if(!s){finish();return}el('choices').replaceChildren();el('scene').textContent=board.name+' · '+s.scene;el('speaker').textContent=s.speaker||'Narrator';el('line').textContent=s.dialogue;const w=el('world'),v=el('veil'),stage=el('stage'),art=el('art'),actors=el('actors');for(const n of [w,v,stage,actors])n.style.animation='none';v.style.background='transparent';void stage.offsetWidth;w.style.setProperty('--sky','hsl('+([...s.scene].reduce((h,c)=>h+c.charCodeAt(0),0)%360)+' 30% 48%)');const duration=s.durationSeconds+'s';const stageEffects=[];if(s.effects.includes('fade-in'))stageEffects.push('fade '+duration+' ease-in both');if(s.effects.includes('camera-shake'))stageEffects.push('shake .35s ease-in-out infinite');w.style.animation=motion.matches?'none':camera[s.cameraMovement]?camera[s.cameraMovement]+' '+duration+' ease-in-out both':'none';stage.style.animation=motion.matches?'none':stageEffects.join(',')||'none';actors.style.animation=motion.matches?'none':s.effects.includes('character-entrance')?'enter 1s ease-out both':'none';v.style.animation=motion.matches?'none':s.effects.includes('fade-to-dark')?'dark '+duration+' ease-in both':'none';const image=s.artwork?.dataUrl||s.backdrop?.dataUrl;art.hidden=!image;el('missing').hidden=!!image;if(image)art.src=image;else art.removeAttribute('src');actors.replaceChildren();for(const id of s.visibleCharacterIds||[]){const c=characters.get(id);if(!c?.reference?.dataUrl)continue;const img=document.createElement('img');img.src=c.reference.dataUrl;img.alt=c.name;actors.append(img)}timer=setTimeout(()=>{if(!s.branches.length){finish();return}const automatic=s.branches.length===1&&!s.branches[0].choiceText.trim()?s.branches[0]:null;if(automatic){const index=board.shots.findIndex(shot=>shot.id===s.id);const next=automatic.targetShotId||board.shots[index+1]?.id;if(next&&shots.has(next))play(next);else finish();return}for(const branch of s.branches)button(branch.choiceText,()=>{if(branch.targetShotId&&shots.has(branch.targetShotId))play(branch.targetShotId)})},s.durationSeconds*1000)}
if(board.shots.length)play(board.shots[0].id);else el('speaker').textContent='No shots yet';</script></html>`;
}
