import type pg from 'pg';
import type { Tx } from '../db.js';
import { AppError } from '../errors.js';
import type { Actor, Ctx } from '../context.js';
import { audit } from './audit.js';

export interface OrderLine { id: string; name: string; price: number; qty: number }

const UUID = /^[0-9a-f-]{36}$/;
const COLS = 'id, category, name, price, sort_order, active';

/** Menu đang bán (khách, quầy). Chủ quán thêm ?all=1 để thấy cả món đang ẩn. */
export async function listMenu(ctx: Ctx, actor: Actor, all = false) {
  const showAll = all && actor.role === 'owner';
  const r = await ctx.db.query(
    `SELECT ${COLS} FROM menu_items WHERE store_id=$1 ${showAll ? '' : 'AND active'} ORDER BY sort_order, name`,
    [ctx.storeId],
  );
  return { items: r.rows };
}

function clean(v: unknown, max: number, label: string): string {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (!s || s.length > max) throw new AppError('VALIDATION', `${label} không hợp lệ (1–${max} ký tự).`);
  return s;
}
function price(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[.\s,]/g, ''));
  if (!Number.isSafeInteger(n) || n <= 0 || n > 10_000_000) throw new AppError('VALIDATION', 'Giá phải là số nguyên dương VNĐ (tối đa 10.000.000).');
  return n;
}
function owner(actor: Actor) { if (actor.role !== 'owner') throw new AppError('FORBIDDEN'); }

export async function createMenuItem(ctx: Ctx, actor: Actor, b: Record<string, unknown>) {
  owner(actor);
  const category = clean(b.category, 40, 'Nhóm món');
  const name = clean(b.name, 60, 'Tên món');
  const p = price(b.price);
  // Món mới xếp cuối nhóm của nó (nhóm mới xếp cuối menu).
  const so = await ctx.db.query(
    `SELECT COALESCE((SELECT max(sort_order)+1 FROM menu_items WHERE store_id=$1 AND category=$2),
                     (SELECT (COALESCE(max(sort_order),0)/100+1)*100 FROM menu_items WHERE store_id=$1)) AS n`,
    [ctx.storeId, category],
  );
  const r = await ctx.db.query(
    `INSERT INTO menu_items(store_id, category, name, price, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING ${COLS}`,
    [ctx.storeId, category, name, p, so.rows[0].n],
  );
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'menu.created', targetType: 'menu_item', targetId: r.rows[0].id, requestId: actor.requestId, ip: actor.ip, metadata: { name, price: p } });
  return r.rows[0];
}

export async function updateMenuItem(ctx: Ctx, actor: Actor, id: string, b: Record<string, unknown>) {
  owner(actor);
  if (!UUID.test(id)) throw new AppError('NOT_FOUND');
  const cur = await ctx.db.query(`SELECT ${COLS} FROM menu_items WHERE id=$1 AND store_id=$2`, [id, ctx.storeId]);
  const x = cur.rows[0];
  if (!x) throw new AppError('NOT_FOUND');
  const next = {
    category: b.category !== undefined ? clean(b.category, 40, 'Nhóm món') : x.category,
    name: b.name !== undefined ? clean(b.name, 60, 'Tên món') : x.name,
    price: b.price !== undefined ? price(b.price) : Number(x.price),
    active: typeof b.active === 'boolean' ? b.active : x.active,
  };
  const r = await ctx.db.query(
    `UPDATE menu_items SET category=$3, name=$4, price=$5, active=$6, updated_at=now() WHERE id=$1 AND store_id=$2 RETURNING ${COLS}`,
    [id, ctx.storeId, next.category, next.name, next.price, next.active],
  );
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'menu.updated', targetType: 'menu_item', targetId: id, requestId: actor.requestId, ip: actor.ip, metadata: { name: next.name, price: next.price, old_price: Number(x.price), active: next.active } });
  return r.rows[0];
}

/** Xóa món: các giao dịch cũ vẫn giữ tên + giá đã bán (lưu trong giao dịch), nên xóa an toàn. */
export async function deleteMenuItem(ctx: Ctx, actor: Actor, id: string) {
  owner(actor);
  if (!UUID.test(id)) throw new AppError('NOT_FOUND');
  const r = await ctx.db.query('DELETE FROM menu_items WHERE id=$1 AND store_id=$2 RETURNING name', [id, ctx.storeId]);
  if (!r.rows[0]) throw new AppError('NOT_FOUND');
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'menu.deleted', targetType: 'menu_item', targetId: id, requestId: actor.requestId, ip: actor.ip, metadata: { name: r.rows[0].name } });
  return { ok: true };
}

/** Chuẩn hóa đơn món từ client: [{id, qty}] -> gộp trùng, sắp xếp (để băm idempotency ổn định). */
export function normalizeOrder(raw: unknown): { id: string; qty: number }[] | null {
  if (raw == null) return null;
  if (!Array.isArray(raw) || raw.length > 60) throw new AppError('VALIDATION', 'Đơn món không hợp lệ.');
  const m = new Map<string, number>();
  for (const it of raw) {
    const id = (it as { id?: unknown })?.id, qty = Number((it as { qty?: unknown })?.qty);
    if (typeof id !== 'string' || !UUID.test(id) || !Number.isInteger(qty) || qty < 1 || qty > 99) throw new AppError('VALIDATION', 'Đơn món không hợp lệ.');
    m.set(id, (m.get(id) || 0) + qty);
  }
  if (!m.size) return null;
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, qty]) => ({ id, qty }));
}

/**
 * Tính tiền đơn món ở MÁY CHỦ theo giá hiện tại trong menu (không tin giá từ client).
 * Số tiền client gửi phải khớp tổng: nếu chủ quán vừa đổi giá, báo để quầy/khách tải lại menu.
 */
export async function priceOrder(c: Tx | pg.Pool, storeId: string, order: { id: string; qty: number }[], amount: number): Promise<OrderLine[]> {
  const r = await c.query('SELECT id, name, price FROM menu_items WHERE store_id=$1 AND active AND id = ANY($2::uuid[])', [storeId, order.map((o) => o.id)]);
  const byId = new Map(r.rows.map((x) => [x.id as string, x]));
  const lines: OrderLine[] = order.map((o) => {
    const x = byId.get(o.id);
    if (!x) throw new AppError('MENU_CHANGED', 'Có món vừa ngừng bán hoặc đã đổi. Tải lại menu rồi chọn lại.');
    return { id: o.id, name: x.name, price: Number(x.price), qty: o.qty };
  });
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  if (total !== amount) throw new AppError('MENU_CHANGED', 'Giá món vừa được cập nhật. Tải lại menu rồi kiểm tra lại tổng tiền.');
  return lines;
}

export const orderSummary = (lines: OrderLine[]) => lines.map((l) => `${l.qty}× ${l.name}`).join(', ').slice(0, 190);

/** Menu mặc định khi tạo cửa hàng mới (giống bảng menu tại quán; chủ quán sửa trong Quản trị → Menu). */
export const DEFAULT_MENU: [string, string, number, number][] = [
  ['Cà Phê Pha Máy', 'Đen (Nóng/Đá)', 32000, 100],
  ['Cà Phê Pha Máy', 'Nâu (Nóng/Đá)', 38000, 101],
  ['Cà Phê Pha Máy', 'Phê Xỉu (Nóng/Đá)', 42000, 102],
  ['Cà Phê Pha Máy', 'Cà Phê Muối', 42000, 103],
  ['Cà Phê Pha Máy', 'Cà Phê Dừa', 42000, 104],
  ['Cà Phê Pha Máy', 'Cà Phê Hạnh Nhân Machiato', 49000, 105],
  ['Trà Sữa', 'Olong Nguyên Vị', 49000, 200],
  ['Trà Sữa', 'Olong Nướng', 52000, 201],
  ['Trà Sữa', 'Olong Gạo Rang', 49000, 202],
  ['Trà Sữa', 'Olong Hạnh Nhân Sữa Dừa', 52000, 203],
  ['Trà Sữa', 'Hồng Trà Sữa', 49000, 204],
  ['Trà Sữa', 'Hồng Trà Kem Cheese', 52000, 205],
  ['Trà Trái Cây', "Trà Quýt Lam's", 55000, 300],
  ['Trà Trái Cây', 'Trà Dứa Dừa', 45000, 301],
  ['Trà Trái Cây', 'Trà Hibicus Hạt Chia', 45000, 302],
  ['Trà Trái Cây', 'Trà Cam Đào Mật Ong', 49000, 303],
  ['Trà Trái Cây', 'Trà Hibicus Vải Hoa Hồng', 49000, 304],
  ['Trà Trái Cây', 'Trà Lựu Mâm Xôi', 49000, 305],
  ['Trà Trái Cây', 'Trà Dưa Lưới', 49000, 306],
  ['Matcha / Chocolate', 'Matcha Latte (Nóng/Đá)', 49000, 400],
  ['Matcha / Chocolate', 'Matcha Coco', 49000, 401],
  ['Matcha / Chocolate', 'Matcha Nước Dừa', 49000, 402],
  ['Matcha / Chocolate', 'Matcha Quýt Vàng', 45000, 403],
  ['Matcha / Chocolate', 'Chocolate (Nóng/Đá)', 49000, 404],
  ['Matcha / Chocolate', 'Chocolate Kem Cheese', 49000, 405],
  ['Matcha / Chocolate', 'Chocolate Kem Dừa Non', 49000, 406],
  ['Nước Ép Trái Cây', 'Nước Cam', 42000, 500],
  ['Nước Ép Trái Cây', 'Nước Thơm', 42000, 501],
  ['Nước Ép Trái Cây', 'Nước Dưa Hấu', 42000, 502],
  ['Nước Ép Trái Cây', 'Dừa Tươi', 49000, 503],
  ['Nước Ép Trái Cây', 'Cam - Dưa Hấu', 45000, 504],
  ['Nước Ép Trái Cây', 'Thơm - Tắc - Hạt Chia', 45000, 505],
  ['Yogurt', 'Yogurt Đá', 39000, 600],
  ['Yogurt', 'Yogurt Hạt Đác', 45000, 601],
  ['Yogurt', 'Yogurt Xoài', 55000, 602],
  ['Yogurt', 'Yogurt Việt Quất', 55000, 603],
  ['Yogurt', 'Yogurt Cam Vàng', 49000, 604],
  ['Yogurt', 'Yogurt Phúc Bồn Tử', 55000, 605],
  ['Đá Xay', 'Matcha Dừa Non', 55000, 700],
  ['Đá Xay', 'Chocomint', 55000, 701],
  ['Đá Xay', 'Kumquat Đào', 42000, 702],
  ['Sinh Tố', 'Sinh Tố Bơ', 49000, 800],
  ['Sinh Tố', 'Sinh Tố Mãng Cầu', 49000, 801],
  ["Topping", "Trân châu đen", 10000, 900],
  ["Topping", "Trân châu trắng", 10000, 901],
  ["Topping", "Trân châu ô long", 10000, 902],
  ["Topping", "Đào ngâm", 10000, 903],
  ["Topping", "Vải ngâm", 10000, 904],
  ["Topping", "Kem muối", 10000, 905],
  ["Topping", "Kem cheese", 10000, 906],
  ["Topping", "Ly đá lớn", 2000, 907],
  ["Topping", "Ly đá nhỏ", 1000, 908],
  ["Bánh & bánh bao", "Bánh mì que", 19000, 1000],
  ["Bánh & bánh bao", "Bánh pate chaud", 25000, 1001],
  ["Bánh & bánh bao", "Bánh cafe bun", 25000, 1002],
  ["Bánh & bánh bao", "Bánh pizza", 35000, 1003],
  ["Bánh & bánh bao", "Bánh giò", 25000, 1004],
  ["Bánh & bánh bao", "Bánh bao gà nấm", 29000, 1005],
  ["Bánh & bánh bao", "Bánh bao đặc biệt", 29000, 1006],
  ["Bánh & bánh bao", "Bánh bao siêu đặc biệt", 32000, 1007],
  ["Bánh & bánh bao", "Bánh bao xá xíu", 22000, 1008],
  ["Bánh & bánh bao", "Bánh bao lá dứa", 16000, 1009],
  ["Bánh & bánh bao", "Bánh bao 1 trứng", 22000, 1010],
  ["Bánh & bánh bao", "Bánh bao 2 trứng", 25000, 1011],
  ["Bánh & bánh bao", "Bánh bao kim sa", 19000, 1012],
  ["Ăn vặt", "Khô gà", 18000, 1100],
  ["Ăn vặt", "Khô bò", 18000, 1101],
  ["Ăn vặt", "Mít sấy", 27000, 1102],
  ["Ăn vặt", "Xoài, ổi sấy", 25000, 1103],
  ["Ăn vặt", "Đậu phộng da cá", 18000, 1104],
  ["Ăn vặt", "Bắp nếp sấy giòn", 18000, 1105],
  ["Ăn vặt", "Hạt điều tỏi ớt", 18000, 1106],
  ["Ăn vặt", "Đậu hà lan sấy", 18000, 1107],
  ["Ăn vặt", "Cơm cháy VIP", 31000, 1108],
  ["Ăn vặt", "Cơm cháy chà bông", 29000, 1109],
  ["Ăn vặt", "Bắp rang bơ", 18000, 1110],
  ["Ăn vặt", "Bắp chiên mắm", 18000, 1111],
  ["Ăn vặt", "Mì ly", 18000, 1112],
  ["Ăn vặt", "Bánh tráng xì lay", 18000, 1113],
  ["Ăn vặt", "Bánh tráng vị gà cay", 35000, 1114],
  ["Ăn vặt", "Bánh tráng vị khô bò", 35000, 1115],
  ["Ăn vặt", "Bánh tráng vị tỏi ớt", 35000, 1116],
  ["Ăn vặt", "Bánh tráng vị rong biển", 35000, 1117],
];

export async function seedDefaultMenu(c: Tx | pg.Pool, storeId: string) {
  for (const [category, name, price, sort] of DEFAULT_MENU) {
    await c.query('INSERT INTO menu_items(store_id, category, name, price, sort_order) VALUES ($1,$2,$3,$4,$5)', [storeId, category, name, price, sort]);
  }
}
