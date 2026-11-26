// 테스트용 D1: Node 내장 SQLite 에 이 저장소의 마이그레이션을 차례로 올린다.
// D1 의 쓰는 부분(prepare · bind · first · all · run · batch)만 흉내 낸다. batch 는 한 트랜잭션이다.
// Worker 의 타입 검사는 Node 타입을 모르므로 node: 모듈은 이름을 만들어 불러온다(테스트에서만 쓴다).

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
const load = (name: string): Promise<Any> => import(/* @vite-ignore */ `node:${name}`)

type Bound = { sql: string; params: unknown[] }

export async function memoryD1(): Promise<D1Database & { raw: Any }> {
  const [{ DatabaseSync }, fs] = await Promise.all([load('sqlite'), load('fs')])
  const raw = new DatabaseSync(':memory:')
  const dir = new URL('../migrations/', (import.meta as Any).url as string)
  for (const f of (fs.readdirSync(dir) as string[]).filter(n => n.endsWith('.sql')).sort()) raw.exec(fs.readFileSync(new URL(f, dir), 'utf8'))

  const reads = (sql: string) => /^\s*(SELECT|WITH)\b/i.test(sql) || /\bRETURNING\b/i.test(sql)
  const exec = ({ sql, params }: Bound) => {
    const st = raw.prepare(sql)
    if (reads(sql)) return { success: true, results: st.all(...(params as never[])), meta: { changes: 0 } }
    const r = st.run(...(params as never[]))
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }
  }

  const statement = (b: Bound) => ({
    __bound: b,
    bind: (...params: unknown[]) => statement({ sql: b.sql, params }),
    first: async () => (raw.prepare(b.sql).get(...(b.params as never[])) as unknown) ?? null,
    all: async () => exec(b),
    run: async () => exec(b),
    raw: async () => (raw.prepare(b.sql).all(...(b.params as never[])) as object[]).map(r => Object.values(r)),
  })

  const db = {
    raw,
    prepare: (sql: string) => statement({ sql, params: [] }),
    batch: async (stmts: { __bound: Bound }[]) => {
      raw.exec('BEGIN')
      try {
        const out = stmts.map(s => exec(s.__bound))
        raw.exec('COMMIT')
        return out
      } catch (e) {
        raw.exec('ROLLBACK')
        throw e
      }
    },
    exec: async (sql: string) => {
      raw.exec(sql)
      return { count: 0, duration: 0 }
    },
  }
  return db as unknown as D1Database & { raw: Any }
}
