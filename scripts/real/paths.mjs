// 資料夾（紀錄、截圖、樣板快取、GO 檔）：環境變數 MAJ_DATA 指定，預設 output/live/godcome
import { mkdirSync } from 'node:fs';
export const DATA = (process.env.MAJ_DATA ?? 'output/live/godcome').replace(/[\\/]+$/, '');
mkdirSync(`${DATA}/play`, { recursive: true });
mkdirSync(`${DATA}/cache`, { recursive: true });
