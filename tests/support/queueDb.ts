// A stand-in for the database behind /api/agent/jobs and /api/agent/extension: rows in, rows out, and a list of
// what was written. It knows the filters those routes narrow by (column = value, step or job in a list); the rest
// only have to be there. A `where` makes a table answer by the whole request.
type Row = Record<string, unknown>;
export type Asked = { table: string; eq: Row; in: Record<string, unknown[]>; or?: string };
export function queueDb(tables: Record<string, Row[]>, where: (asked: Asked) => Row[] | undefined = () => undefined, versions = false) {
  let version = 0;
  const stamp = (table: string) => versions && ["applications","apply_jobs"].includes(table) ? {updated_at: "v" + ++version} : {};
  const written: { table: string; insert?: Row[]; update?: Row; eq?: Row }[] = [];
  const db = {
    // The one function these routes call: a device says how its job stands.
    rpc: async (_name: string, call: { p_job_id: string; p_status: string }) => {
      for (const job of tables.apply_jobs ?? []) if (job.id === call.p_job_id) job.status = call.p_status;
      return { data: true, error: null };
    },
    storage: { from: () => ({ download: async () => ({ data: null }), upload: async () => ({ error: null }), createSignedUrls: async () => ({ data: [] }) }) },
    from(table: string) {
      const asked: Asked = { table, eq: {}, in: {} };
      let one = false, change: Row | null = null, added: Row[] | null = null;
      const valueAt = (row: Row, key: string) => {
        const [column, field] = key.split("->>");
        const value = field ? (row[column] as Row | null)?.[field] : row[column];
        return value == null ? null : field ? String(value) : value;
      };
      const rows = () => (where(asked) ?? tables[table] ?? []).filter(row =>
        Object.entries(asked.eq).every(([key, value]) => valueAt(row,key) === value) &&
        Object.entries(asked.in).every(([key, list]) => list.includes(valueAt(row,key))));
      const answer = () => {
        if (added) return { data: one ? added[0] : added, error: null };
        const found = rows();
        if (change) for (const row of found) Object.assign(row, change, stamp(table));
        return { data: one ? found[0] ?? null : found, error: null, count: found.length };
      };
      const chain: Record<string, unknown> = {
        eq: (key: string, value: unknown) => { asked.eq[key] = value; return chain; },
        is: (key: string, value: unknown) => { asked.eq[key] = value; return chain; },
        in: (key: string, value: unknown[]) => { asked.in[key] = value; return chain; },
        or: (filter: string) => { asked.or = filter; return chain; },
        maybeSingle: () => { one = true; return chain; },
        single: () => { one = true; return chain; },
        update: (value: Row) => { change = value; written.push({ table, update: value, eq: asked.eq }); return chain; },
        insert: (value: Row | Row[]) => {
          added = [value].flat().map(row => ({ id: `new-${table}`, ts: new Date().toISOString(), ...row, ...stamp(table) }));
          (tables[table] ??= []).unshift(...added);
          written.push({ table, insert: added });
          return chain;
        },
        then: (done: (value: unknown) => void, failed?: (error: unknown) => void) => { try { done(answer()); } catch (error) { failed?.(error); } },
      };
      for (const name of ["select", "neq", "not", "gte", "lte", "like", "order", "limit", "range", "abortSignal", "throwOnError"]) chain[name] = () => chain;
      return chain;
    },
  };
  return { db, written };
}

// Supply the owner and database defaults explicitly for the short queue fixtures.
export function queueDbFor(userId: string) {
  return (tables: Record<string, Row[]>, where?: (asked: Asked) => Row[] | undefined, versions = false) => {
    const seed = (rows: Row[], table: string) => {
      for (const row of rows) {
        if (!("user_id" in row)) row.user_id = userId;
        if (table === "apply_jobs") row.updated_at ??= "initial";
      }
      return rows;
    };
    for (const [table,rows] of Object.entries(tables)) seed(rows,table);
    return queueDb(tables, asked => {
      const rows = where?.(asked);
      return rows && seed(rows,asked.table);
    }, versions);
  };
}
