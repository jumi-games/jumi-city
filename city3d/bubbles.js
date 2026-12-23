/**
 * 世界內喊話泡泡（diegetic 通知，2026-12-23 使用者批評後新增）。
 *
 * 通知不再跳 HUD 字牆：市民頭上冒泡泡喊話、焗米自己頭上也有反應泡。
 * 本模組只負責畫泡泡（canvas 貼圖 sprite），說什麼、何時說由呼叫端
 * （live 膠水 + systems/social 台詞規則）決定，不改遊戲狀態。
 *
 * 單一真相：live import 由本檔以 `npm run build:live` 編譯出的
 * `city3d/bubbles.js`（check-live-sync 閘門驗證同步）。
 */
import * as THREE from 'three';
const W = 512;
const H = 176;
const MAX_CHARS_PER_LINE = 9;
const MAX_LINES = 3;
function wrapLines(text) {
    const clean = text.replace(/\s+/g, ' ').trim();
    const lines = [];
    let rest = clean;
    while (rest.length > MAX_CHARS_PER_LINE && lines.length < MAX_LINES - 1) {
        lines.push(rest.slice(0, MAX_CHARS_PER_LINE));
        rest = rest.slice(MAX_CHARS_PER_LINE);
    }
    if (rest.length > MAX_CHARS_PER_LINE + 2) {
        rest = `${rest.slice(0, MAX_CHARS_PER_LINE + 1)}…`;
    }
    if (rest.length > 0)
        lines.push(rest);
    return lines.length > 0 ? lines : ['…'];
}
export class SpeechBubble {
    sprite;
    canvas;
    texture;
    timer = 0;
    constructor(scale = 7.2) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = W;
        this.canvas.height = H;
        this.texture = new THREE.CanvasTexture(this.canvas);
        this.texture.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({
            map: this.texture,
            transparent: true,
            depthWrite: false,
            depthTest: false, // 喊話要讀得到,不被牆切掉
        });
        this.sprite = new THREE.Sprite(mat);
        this.sprite.scale.set(scale, (scale * H) / W, 1);
        this.sprite.renderOrder = 8;
        this.sprite.visible = false;
    }
    /** 冒泡喊一句；dur 秒後自動收起（update 驅動）。 */
    say(text, dur = 3) {
        const ctx = this.canvas.getContext('2d');
        if (!ctx)
            return;
        ctx.clearRect(0, 0, W, H);
        const lines = wrapLines(text);
        const boxH = 40 + lines.length * 58;
        const boxY = H - 26 - boxH;
        ctx.fillStyle = 'rgba(255,248,232,0.96)';
        ctx.strokeStyle = 'rgba(40,26,14,0.9)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(10, boxY, W - 20, boxH, 26);
        ctx.fill();
        ctx.stroke();
        // 小尾巴指向頭頂
        ctx.beginPath();
        ctx.moveTo(W / 2 - 16, H - 28);
        ctx.lineTo(W / 2 + 16, H - 28);
        ctx.lineTo(W / 2, H - 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#2a1a0c';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 54px "PingFang TC","Microsoft JhengHei",sans-serif';
        lines.forEach((line, i) => {
            ctx.fillText(line, W / 2, boxY + 44 + i * 58);
        });
        this.texture.needsUpdate = true;
        this.timer = dur;
        this.sprite.visible = true;
    }
    update(dt) {
        if (this.timer <= 0)
            return;
        this.timer -= dt;
        if (this.timer <= 0)
            this.sprite.visible = false;
    }
    get talking() {
        return this.timer > 0;
    }
}
