"""
第九局起你打牌的逐格拖牌位置：從參考影片抓出拖著的那張牌的牌面中心 [時間, x, y]。

用法（在專案根目錄）：
  node scripts/drag-track/dump-discards.mjs > discards.json
  python scripts/drag-track/track.py 9 31 discards.json paths.json [all]   （VIDEO=影片路徑，不寫就取 doc/ 第一個 mp4；all = 已經有逐格位置的也重抓）
  node scripts/drag-track/insert.mjs paths.json

做法：
- 影片每格縮成 1150×720（同比對工具）。牌面是白色（RGB 都 > 205、彩度 < 30）。
- 牌面頂邊：一列白色寬 58–74 像素、往上 3 列幾乎沒有白、往下 12 列幾乎全白；中心 = 頂邊 + 43.5（第一到八局量過的）。
- 每個候選位置串成軌跡，取從拿起高度（y 445–505）出發、有移動（x 或 y 至少 8 像素）、最後停在 y < 485 的那一條（拿起又放回、回到手牌高度的不算）。
- 找到後拿那一格的牌面當模板，逐格在前一個位置附近比對（cv2.matchTemplate），拖過牌河白色時也跟得住。
- 時間 = 格數 / 59.711（比對工具在第 t 秒拿的也是這一格）；同一位置連續的只留頭尾；找不到的那次照舊用預設拿起。
- 跟第五到八局逐格抄錄的位置比：中位數差 1 像素內。
"""
import cv2, numpy as np, json, sys, math
import glob, os
VID = os.environ.get('VIDEO') or sorted(glob.glob('doc/*.mp4'))[0]
FPS = 59.711
Y0, Y1 = 90, 560
class Reader:
    def __init__(self):
        self.cap = cv2.VideoCapture(VID); self.pos = None
    def frame(self, f):
        if self.pos is None or f < self.pos or f > self.pos + 300:
            self.cap.set(cv2.CAP_PROP_POS_FRAMES, f); self.pos = f
        while self.pos < f:
            self.cap.grab(); self.pos += 1
        ok, img = self.cap.read(); self.pos += 1
        return cv2.resize(img, (1150, 720), interpolation=cv2.INTER_LINEAR)
def white(img):
    b = img[..., 0].astype(np.int16); g = img[..., 1].astype(np.int16); r = img[..., 2].astype(np.int16)
    mn = np.minimum(np.minimum(r, g), b); mx = np.maximum(np.maximum(r, g), b)
    return (mn > 205) & (mx - mn < 30)
def faces(img):
    W = white(img)
    M = W[Y0:Y1].astype(np.uint8)
    C = M
    n, lab, st, _ = cv2.connectedComponentsWithStats(C, 8)
    out = []
    for i in range(1, n):
        x, y, w, h, a = st[i]
        edge = x == 0 or x + w >= 1150
        if not ((58 <= w <= 72) or (edge and 30 <= w <= 72)): continue
        if h < 90: continue
        a0, a1 = x, x + w - 1
        span = w
        # top：從 component 頂往上確認、往下找第一個白 ≥10% 的列
        yy = y + Y0
        while yy > 0 and W[yy - 1, a0:a1 + 1].sum() >= 0.1 * span: yy -= 1
        while W[yy, a0:a1 + 1].sum() < 0.1 * span: yy += 1
        # run at yy+5 for x
        row = W[yy + 5, a0:a1 + 1]
        idx = np.nonzero(row)[0]
        if len(idx) == 0: continue
        l, r = a0 + idx[0], a0 + idx[-1]
        xc = (l + r) / 2 + 1
        if l == 0: xc = r - 32.5 + 1
        if r >= 1149: xc = l + 32.5
        out.append(dict(top=int(yy), x=float(xc), y=yy + 43.5, w=int(w), h=int(h), l=int(l), r=int(r)))
    return out

def runs_of(row):
    d = np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
    s = np.nonzero(d == 1)[0]; e = np.nonzero(d == -1)[0] - 1
    return list(zip(s, e))
def faces2(img):
    W = white(img); out = []
    seen = []
    for y in range(Y0 + 3, Y1 - 95):
        for l, r in runs_of(W[y]):
            w = r - l + 1
            edge = l == 0 or r >= 1149
            if not (58 <= w <= 74 or (edge and 30 <= w <= 74)): continue
            if W[y - 3, l:r + 1].mean() >= 0.3: continue
            if any(abs(l - a) <= 6 and abs(r - b) <= 6 and abs(y - t) <= 12 for a, b, t in seen): continue
            band = W[y + 1:y + 13, l + 2:r - 1]
            if band.size == 0 or band.mean() < 0.85: continue
            top = y - 3
            while W[top, l:r + 1].mean() < 0.1: top += 1
            seen.append((l, r, y))
            rr = [q for q in runs_of(W[top + 6, max(0, l - 6):min(1150, r + 7)])]
            if rr:
                q = max(rr, key=lambda q: q[1] - q[0]); l, r = max(0, l - 6) + q[0], max(0, l - 6) + q[1]
            xc = (l + r) / 2 + 1
            if l == 0: xc = r - 32.5 + 1
            if r >= 1149: xc = l + 32.5
            out.append(dict(top=int(top), x=float(xc), y=float(top + 43.5), w=int(w), l=int(l), r=int(r)))
    return out


if __name__ == "__main__":
    D = json.load(open(sys.argv[3], encoding="utf-8")); OUT = sys.argv[4]
    faces = faces2
    todo = [d for d in D if int(sys.argv[1]) <= d['h'] <= int(sys.argv[2]) and not d['ready'] and (not d['has'] or sys.argv[5:] == ['all'])]
    R = Reader(); res = []
    for d in todo:
        at = d['at']; fa = math.ceil(at * FPS - 1e-6) - 1
        fb = round(max((d['prev'] or at - 3) + 0.05, at - 3.0) * FPS)
        base = faces(R.frame(fb))
        tracks = []
        for f in range(fb + 1, fa + 1):
            cs = [c for c in faces(R.frame(f)) if not any(abs(c['x'] - b['x']) < 4 and abs(c['y'] - b['y']) < 4 for b in base)]
            used = set()
            for tr in sorted(tracks, key=lambda tr: -tr['last']):
                if f - tr['last'] > 5: continue
                px, py = tr['pts'][tr['last']]
                best = None
                for i, c in enumerate(cs):
                    if i in used: continue
                    dd = abs(c['x'] - px) + abs(c['y'] - py)
                    if dd <= 160 and (best is None or dd < best[0]): best = (dd, i)
                if best:
                    used.add(best[1]); c = cs[best[1]]; tr['pts'][f] = (c['x'], c['y']); tr['last'] = f
            for i, c in enumerate(cs):
                if i not in used: tracks.append(dict(pts={f: (c['x'], c['y'])}, last=f, first=f))
        lift = lambda tr: 445 <= tr['pts'][tr['first']][1] <= 505
        moved = lambda tr: max(max(v[k] for v in tr['pts'].values()) - min(v[k] for v in tr['pts'].values()) for k in (0, 1)) >= 8
        high = lambda tr: tr['pts'][tr['last']][1] < 485
        ok = [tr for tr in tracks if lift(tr) and len(tr['pts']) >= 3 and moved(tr) and high(tr)]
        tr = max(ok, key=lambda tr: (tr['last'], len(tr['pts']))) if ok else None
        det = {}
        if tr:
            # 第一個完整寬度的偵測當模板，之後逐格在前一個位置附近找
            f1 = None
            for f in sorted(tr['pts']):
                img = R.frame(f)
                c = [c for c in faces(img) if abs(c['x'] - tr['pts'][f][0]) < 1 and abs(c['y'] - tr['pts'][f][1]) < 1]
                if c and c[0]['w'] >= 58 and c[0]['l'] > 0 and c[0]['r'] < 1149: f1, c1 = f, c[0]; break
            if f1 is None:
                det = dict(tr['pts'])
            else:
                img = R.frame(f1); P = 90
                T = img[c1['top'] + 2:c1['top'] + 92, c1['l'] + 3:c1['r'] - 2]
                ox, oy = c1['x'] - (c1['l'] + 3), 43.5 - 2
                def find(f, px, py):
                    im = cv2.copyMakeBorder(R.frame(f), P, P, P, P, cv2.BORDER_CONSTANT, value=0)
                    x0 = int(px - ox - 100) + P; y0 = int(py - oy - 130) + P
                    x0 = max(0, x0); y0 = max(0, y0)
                    win = im[y0:y0 + T.shape[0] + 260, x0:x0 + T.shape[1] + 200]
                    if win.shape[0] < T.shape[0] or win.shape[1] < T.shape[1]: return None
                    m = cv2.matchTemplate(win, T, cv2.TM_CCOEFF_NORMED)
                    _, sc, _, loc = cv2.minMaxLoc(m)
                    return sc, loc[0] + x0 - P + ox, loc[1] + y0 - P + oy
                det[f1] = (c1['x'], c1['y'])
                px, py = det[f1]
                for f in range(f1 + 1, fa + 1):
                    r = find(f, px, py)
                    if not r or r[0] < 0.55 or r[2] > 520: break
                    px, py = r[1], r[2]; det[f] = (px, py)
                px, py = det[f1]
                for f in range(f1 - 1, max(fb, f1 - 30), -1):
                    r = find(f, px, py)
                    if not r or r[0] < 0.55 or r[2] > 505: break
                    px, py = r[1], r[2]; det[f] = (px, py)
        run = sorted(det)
        if run and det[run[-1]][1] >= 485: run = []
        path = []
        for f in run:
            x, y = round(det[f][0] * 2) / 2, round(det[f][1] * 2) / 2
            path.append([round(f / FPS, 3), x, y])
        # 相同位置連續的只留頭尾
        comp = []
        for i, p in enumerate(path):
            same_prev = i > 0 and path[i-1][1:] == p[1:]
            same_next = i + 1 < len(path) and path[i+1][1:] == p[1:]
            if same_prev and same_next: continue
            comp.append(p)
        res.append(dict(h=d['h'], at=at, tile=d['tile'], n=len(run), gapEnd=round((fa - run[-1]) if run else -1), fa=fa, path=comp))
        print(d['h'], at, d['tile'], len(run), comp[:1], comp[-1:] , flush=True)
    json.dump(res, open(OUT, "w"))
