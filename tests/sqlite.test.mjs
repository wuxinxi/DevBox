import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { createTestViteServer } from './helpers/vite-server.mjs'
import vue from '@vitejs/plugin-vue'
import { createRenderer, ssrContextKey, nextTick } from 'vue'
import { gzipSync, zipSync } from 'fflate'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../', import.meta.url))
const server = await createTestViteServer({
  configFile: false,
  root,
  logLevel: 'silent',
  resolve: { alias: { '@': `${root}src` } },
  server: { middlewareMode: true, watch: null },
  plugins: [vue(), {
    name: 'sqlite-test-wasm',
    enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('.wasm?url')) return '\0sqlite-test-wasm'
      // The workbench tests exercise setup and messaging, without mounting its layout shell.
      if (id.endsWith('/ToolShell.vue')) return '\0sqlite-test-shell'
    },
    load(id) {
      if (id === '\0sqlite-test-shell') return 'export default {}'
      if (id === '\0sqlite-test-wasm') {
        return `export default ${JSON.stringify(require.resolve('sql.js/dist/sql-wasm.wasm'))}`
      }
    },
  }],
})

let response
let requestId = 0
const originalSelf = globalThis.self
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const storedValues = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storedValues.get(key) ?? null,
    setItem: (key, value) => storedValues.set(key, value),
  },
})
globalThis.self = {
  postMessage(message) {
    if (message.type !== 'progress') response = structuredClone(message)
  },
}
await server.ssrLoadModule('/src/tools/json/sqlite/sqliteWorker.ts')
after(async () => {
  await send({ type: 'close' })
  if (originalSelf === undefined) delete globalThis.self
  else globalThis.self = originalSelf
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
  else delete globalThis.localStorage
  await server.close()
})

async function send(request) {
  response = undefined
  await self.onmessage({ data: { ...request, id: ++requestId } })
  assert.ok(response, 'Worker must complete each request')
  return response
}

async function success(request) {
  const result = await send(request)
  assert.equal(result.ok, true, result.error)
  return result
}

const sql = (query) => success({ type: 'execSql', sql: query })
const fresh = () => success({ type: 'createEmpty', filename: 'test.db' })
const params = (table) => ({
  table, page: 1, pageSize: 100, sortCol: null, sortDir: 'asc',
  filterCol: '__all__', filterOp: 'contains', filterVal: '',
})
const browse = async (table) => (await success({ type: 'browseTable', params: params(table) })).data
const rows = async (query) => (await sql(query)).data.results[0]?.rows ?? []

const exporters = await server.ssrLoadModule('/src/tools/json/sqlite/exporters.ts')
const { default: RowInspector } = await server.ssrLoadModule('/src/tools/json/sqlite/RowInspectorDrawer.vue')
const { default: SqliteTool } = await server.ssrLoadModule('/src/tools/json/SqliteTool.vue')
const { default: QueryPlanTree } = await server.ssrLoadModule('/src/tools/json/sqlite/QueryPlanTree.vue')
const { default: CreateIndexModal } = await server.ssrLoadModule('/src/tools/json/sqlite/CreateIndexModal.vue')
const { default: CreateViewModal } = await server.ssrLoadModule('/src/tools/json/sqlite/CreateViewModal.vue')
const { viewQueryDefinition } = await server.ssrLoadModule('/src/tools/json/sqlite/sqlText.ts')
const { measureStorageRoots } = await server.ssrLoadModule('/src/tools/json/sqlite/storage.ts')
const { buildViewQuery, parseViewQuery, suggestViewJoins } = await server.ssrLoadModule('/src/tools/json/sqlite/viewBuilder.ts')

// Exercise the drawer's actual setup and event handlers without requiring a browser DOM.
function mountComponent(component, props) {
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  })
  const app = renderer.createApp({ ...component, render: () => null }, props)
  app.provide(ssrContextKey, {})
  app.mount({})
  return { state: app._instance.setupState, unmount: () => app.unmount() }
}

function mountRowInspector(props) {
  const events = []
  const mounted = mountComponent(RowInspector, {
    ...props,
    onSave: (fields) => events.push(['save', fields]),
    onCreate: (fields) => events.push(['create', fields]),
    onDuplicate: (fields) => events.push(['duplicate', fields]),
    onClose: () => events.push(['close']),
  })
  return { ...mounted, events }
}

function mountWorkbench() {
  const originalWorker = globalThis.Worker
  const originalWindow = globalThis.window
  const originalPost = self.postMessage
  let worker
  globalThis.Worker = class {
    constructor() { worker = this }
    postMessage(data) { queueMicrotask(() => self.onmessage({ data: structuredClone(data) })) }
    terminate() {}
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  const deferred = []
  let holdStorage = false
  self.postMessage = (message) => {
    if (holdStorage && message.type === 'storageStats') deferred.push(structuredClone(message))
    else worker?.onmessage?.({ data: structuredClone(message) })
  }
  const mounted = mountComponent(SqliteTool, {})
  return {
    state: mounted.state,
    holdStorage: () => { holdStorage = true },
    releaseStorage: () => {
      holdStorage = false
      for (const message of deferred.splice(0)) worker.onmessage({ data: message })
    },
    unmount() {
      mounted.unmount()
      self.postMessage = originalPost
      if (originalWorker === undefined) delete globalThis.Worker
      else globalThis.Worker = originalWorker
      if (originalWindow === undefined) delete globalThis.window
      else globalThis.window = originalWindow
    },
  }
}

test('editing and deleting one row survives a shadowed rowid', async () => {
  await fresh()
  await sql("CREATE TABLE t(rowid INTEGER, value TEXT); INSERT INTO t VALUES(7,'a'),(7,'b')")
  const data = await browse('t')
  assert.notEqual(data.rowids[0], data.rowids[1])
  const edited = await success({
    type: 'updateRow', table: 't', rowid: data.rowids[1],
    fields: [{ column: 'value', value: 'edited' }],
  })
  assert.equal(edited.rowsModified, 1)
  assert.deepEqual((await browse('t')).rows, [[7, 'a'], [7, 'edited']])
  const deleted = await success({ type: 'deleteRow', table: 't', rowid: data.rowids[1] })
  assert.equal(deleted.rowsModified, 1)
  assert.deepEqual((await browse('t')).rows, [[7, 'a']])
})

test('generated columns stay aligned and writable fields round-trip', async () => {
  await fresh()
  await sql("CREATE TABLE g(a INT,b INT GENERATED ALWAYS AS(a*2),c TEXT); INSERT INTO g(a,c) VALUES(3,'original')")
  const data = await browse('g')
  assert.deepEqual(data.columns, ['a', 'b', 'c'])
  assert.deepEqual(data.rows, [[3, 6, 'original']])
  const schema = (await success({ type: 'refreshSchema' })).schema.tables[0]
  assert.equal(schema.columns.find((c) => c.name === 'b').generated, true)
  await success({ type: 'updateRow', table: 'g', rowid: data.rowids[0], fields: [{ column: 'c', value: 'edited' }] })
  assert.deepEqual((await browse('g')).rows, [[3, 6, 'edited']])
  const exported = await success({ type: 'exportTable', params: params('g') })
  assert.deepEqual(exported.columns, ['a', 'b', 'c'])
  assert.deepEqual(exported.rows, [[3, 6, 'edited']])
  const inserts = await success({ type: 'exportTable', params: params('g'), omitGenerated: true })
  assert.deepEqual(inserts.columns, ['a', 'c'])
  assert.deepEqual(inserts.rows, [[3, 'edited']])
})

test('adjacent 64-bit row identifiers and values remain distinct through editing and exporting', async () => {
  await fresh()
  await sql("CREATE TABLE ids(id INTEGER PRIMARY KEY,value TEXT,n INTEGER); INSERT INTO ids VALUES(9007199254740992,'a',9223372036854775807),(9007199254740993,'b',-9223372036854775808)")
  const data = await browse('ids')
  assert.deepEqual(data.rowids, ['9007199254740992', '9007199254740993'])
  assert.deepEqual(data.rows, [
    [9007199254740992n, 'a', 9223372036854775807n],
    [9007199254740993n, 'b', -9223372036854775808n],
  ])
  await success({ type: 'updateRow', table: 'ids', rowid: data.rowids[1], fields: [{ column: 'value', value: 'edited' }, { column: 'n', value: -9223372036854775807n }] })
  assert.deepEqual(await rows('SELECT CAST(id AS TEXT),value,CAST(n AS TEXT) FROM ids ORDER BY id'), [
    ['9007199254740992', 'a', '9223372036854775807'],
    ['9007199254740993', 'edited', '-9223372036854775807'],
  ])
  const exported = await success({ type: 'exportTable', params: params('ids') })
  assert.equal(exported.rows[1][0], 9007199254740993n)
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'roundtrip.db' })
  assert.equal((await browse('ids')).rows[1][0], 9007199254740993n)
  await success({ type: 'deleteRow', table: 'ids', rowid: data.rowids[1] })
  assert.equal((await browse('ids')).rows.length, 1)
})

test('foreign keys are enforced for empty and imported databases', async () => {
  await fresh()
  assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
  await sql('CREATE TABLE p(id INTEGER PRIMARY KEY); CREATE TABLE c(id INTEGER,parent INTEGER REFERENCES p(id) ON DELETE CASCADE); INSERT INTO p VALUES(1); INSERT INTO c VALUES(1,1)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'foreign.db' })
  assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
  await success({ type: 'deleteRow', table: 'p', rowid: (await browse('p')).rowids[0] })
  assert.deepEqual(await rows('SELECT * FROM c'), [])
  const invalid = await send({ type: 'insertRow', table: 'c', fields: [{ column: 'id', value: 2 }, { column: 'parent', value: 42 }] })
  assert.equal(invalid.ok, false)
  assert.match(invalid.error, /FOREIGN KEY/)
})

test('partially failed SQL reports the committed schema and dirty state', async () => {
  await fresh()
  await sql('CREATE TABLE initial(id INT)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'clean.db' })
  const result = await send({ type: 'execSql', sql: 'CREATE TABLE committed(id INT); SELECT * FROM missing;' })
  assert.equal(result.ok, false)
  assert.equal(result.meta?.dirty, true)
  assert.ok(result.schema?.tables.some((t) => t.name === 'committed'))
  assert.deepEqual(await rows('SELECT name FROM sqlite_master WHERE name=\'committed\''), [['committed']])
})

test('tables with all rowid aliases shadowed, views and WITHOUT ROWID tables reject row mutation', async () => {
  await fresh()
  await sql("CREATE TABLE shadow(ROWID INT,_rowid_ INT,oid INT); INSERT INTO shadow VALUES(7,7,7); CREATE TABLE wr(rowid INT PRIMARY KEY) WITHOUT ROWID; INSERT INTO wr VALUES(7); CREATE VIEW v AS SELECT * FROM shadow")
  for (const table of ['shadow', 'wr', 'v']) {
    const data = await browse(table)
    assert.equal(data.hasRowid, false)
    assert.deepEqual(data.rowids, [null])
    for (const type of ['updateRow', 'deleteRow']) {
      const result = await send({ type, table, rowid: '7', fields: [{ column: 'rowid', value: 9 }] })
      assert.equal(result.ok, false)
    }
  }
  assert.deepEqual(await rows('SELECT * FROM shadow'), [[7, 7, 7]])
})

test('a second shadowed alias and signed rowid boundaries still target exactly one row', async () => {
  await fresh()
  await sql("CREATE TABLE t(rowid INT,_rowid_ INT,value TEXT); INSERT INTO t(oid,rowid,_rowid_,value) VALUES(-9223372036854775808,7,7,'min'),(9223372036854775807,7,7,'max')")
  const data = await browse('t')
  assert.deepEqual(data.rowids, ['-9223372036854775808', '9223372036854775807'])
  await success({ type: 'updateRow', table: 't', rowid: data.rowids[1], fields: [{ column: 'value', value: 'edited' }] })
  assert.deepEqual((await browse('t')).rows, [[7, 7, 'min'], [7, 7, 'edited']])
})

test('large integer numeric filters preserve the comparison boundary', async () => {
  await fresh()
  await sql('CREATE TABLE t(n INTEGER); INSERT INTO t VALUES(9007199254740992),(9007199254740993),(9007199254740994)')
  const filtered = { ...params('t'), filterCol: 'n', filterOp: 'gt', filterVal: '9007199254740993' }
  const result = await success({ type: 'browseTable', params: filtered })
  assert.deepEqual(result.data.rows, [[9007199254740994n]])
  assert.equal(result.data.filteredRows, 1)
  assert.deepEqual((await success({ type: 'exportTable', params: filtered })).rows, [[9007199254740994n]])
})

test('all export formats preserve 64-bit integer digits', () => {
  const columns = ['n']
  const values = [[9223372036854775807n], [-9223372036854775808n]]
  for (const format of ['csv', 'json', 'sql', 'markdown']) {
    const { content } = exporters.formatExportPayload(format, 't', columns, values)
    assert.ok(content.includes('9223372036854775807'))
    assert.ok(content.includes('-9223372036854775808'))
  }
  assert.deepEqual(JSON.parse(exporters.exportRowsToJson(columns, values)), [
    { n: '9223372036854775807' }, { n: '-9223372036854775808' },
  ])
  assert.match(exporters.exportRowsToSqlInsert('t', columns, values), /VALUES \(9223372036854775807\)/)
})

test('generated fields cannot be written and SQL exports can be imported again', async () => {
  await fresh()
  await sql("CREATE TABLE g(a INT,b INT GENERATED ALWAYS AS(a*2) STORED,c TEXT); INSERT INTO g(a,c) VALUES(3,'original')")
  for (const type of ['insertRow', 'updateRow']) {
    const result = await send({ type, table: 'g', rowid: '1', fields: [{ column: 'b', value: 9 }] })
    assert.equal(result.ok, false)
    assert.match(result.error, /不可写入/)
  }
  const result = await success({ type: 'exportTable', params: params('g'), omitGenerated: true })
  const inserts = exporters.exportRowsToSqlInsert('g', result.columns, result.rows)
  await sql(`DELETE FROM g; ${inserts}`)
  assert.deepEqual((await browse('g')).rows, [[3, 6, 'original']])
})

test('drawer saves only changed writable fields and keeps untouched SQLite types', async () => {
  await fresh()
  await sql("CREATE TABLE t(id INTEGER PRIMARY KEY,n INTEGER,g INT GENERATED ALWAYS AS(n+1),text_value TEXT); INSERT INTO t VALUES(1,9007199254740993,'original')")
  const data = await browse('t')
  const schema = (await success({ type: 'refreshSchema' })).schema.tables[0]
  const drawer = mountRowInspector({ open: true, mode: 'edit', tableName: 't', tableSchema: schema, columns: data.columns, values: data.rows[0], rowid: data.rowids[0] })
  try {
    const { state, events } = drawer
    state.handleSave()
    assert.deepEqual(events.pop(), ['close'])
    const generated = state.drafts.find((d) => d.column === 'g')
    assert.equal(state.canEditField(generated), false)
    state.onTextInput(generated, '99')
    assert.equal(generated.touched, false)
    state.onTextInput(state.drafts.find((d) => d.column === 'text_value'), 'edited')
    state.handleSave()
    assert.deepEqual(events.pop(), ['save', [{ column: 'text_value', value: 'edited' }]])
    state.onTextInput(state.drafts.find((d) => d.column === 'n'), '9223372036854775806')
    state.handleSave()
    const [, fields] = events.pop()
    assert.equal(fields.find((f) => f.column === 'n').value, 9223372036854775806n)
    await success({ type: 'updateRow', table: 't', rowid: data.rowids[0], fields })
    assert.deepEqual((await browse('t')).rows, [[1, 9223372036854775806n, 9223372036854775807n, 'edited']])
    state.handleDuplicate()
    const [, cloned] = events.pop()
    assert.deepEqual(cloned.map((f) => f.column), ['n', 'text_value'])
    assert.equal(cloned[0].value, 9223372036854775806n)
  } finally {
    drawer.unmount()
  }
})

test('failed SQL without writes leaves an imported database clean', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'clean.db' })
  const result = await send({ type: 'execSql', sql: 'SELECT * FROM missing;' })
  assert.equal(result.ok, false)
  assert.equal(result.meta.dirty, false)
})

test('partial DML failure reports current row counts and releases statements', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT UNIQUE); INSERT INTO t VALUES(1),(2)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'clean.db' })
  const result = await send({ type: 'execSql', sql: 'DELETE FROM t WHERE id=1; INSERT INTO t VALUES(2);' })
  assert.equal(result.ok, false)
  assert.equal(result.meta.dirty, true)
  assert.equal(result.schema.tables[0].rowCount, 1)
  assert.deepEqual(await rows('SELECT * FROM t'), [[2]])
  await sql('DROP TABLE t; VACUUM')
})

test('console keeps bounded results while executing later statements', async () => {
  await fresh()
  const result = await success({ type: 'execSql', maxRows: 2, sql: 'WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<5) SELECT x FROM n; CREATE TABLE completed(id INT); SELECT 9223372036854775807;' })
  assert.deepEqual(result.data.results[0], { columns: ['x'], rows: [[1], [2]], truncated: true, totalCount: 5 })
  assert.deepEqual(result.data.results[1].rows, [[9223372036854775807n]])
  assert.ok(result.schema.tables.some((t) => t.name === 'completed'))
})

test('file, gzip, zip and sample entry points enable foreign keys', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT)')
  const bytes = new Uint8Array((await success({ type: 'exportDb' })).buffer)
  for (const [name, content] of [
    ['test.db', bytes], ['test.db.gz', gzipSync(bytes)], ['test.zip', zipSync({ 'test.db': bytes })],
  ]) {
    await success({ type: 'openFile', file: new File([content], name) })
    assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
  }
  await success({ type: 'loadSample' })
  assert.deepEqual(await rows('PRAGMA foreign_keys'), [[1]])
})

test('failed batches refresh the actual workbench state through Worker messages', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  const originalWorker = globalThis.Worker
  const originalWindow = globalThis.window
  const originalPost = self.postMessage
  let worker
  globalThis.Worker = class {
    constructor() { worker = this }
    postMessage(data) { queueMicrotask(() => self.onmessage({ data: structuredClone(data) })) }
    terminate() {}
  }
  globalThis.window = { addEventListener() {}, removeEventListener() {} }
  self.postMessage = (message) => worker?.onmessage?.({ data: structuredClone(message) })
  const mounted = mountComponent(SqliteTool, {})
  try {
    const { state } = mounted
    const opened = await state.callWorker({ type: 'openBuffer', buffer, filename: 'clean.db' })
    state.applySqlDatabaseState(opened.meta, opened.schema)
    state.sqlText = 'DROP TABLE t; CREATE TABLE committed(id INT); SELECT * FROM missing;'
    await state.runSql()
    assert.match(state.sqlError, /no such table/)
    assert.equal(state.dbMeta.dirty, true)
    assert.deepEqual(state.dbSchema.tables.map((t) => t.name), ['committed'])
    assert.equal(state.activeTable, 'committed')
    assert.equal(state.browseData.table, 'committed')
    state.sqlText = 'DROP TABLE committed; SELECT * FROM missing;'
    await state.runSql()
    assert.equal(state.activeTable, '')
    assert.equal(state.browseData, null)
  } finally {
    mounted.unmount()
    self.postMessage = originalPost
    if (originalWorker === undefined) delete globalThis.Worker
    else globalThis.Worker = originalWorker
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('multi-condition AND/OR filters and notEquals handle NULLs safely', async () => {
  await fresh()
  await sql("CREATE TABLE items(id INT, tag TEXT, score INT); INSERT INTO items VALUES(1, 'alpha', 10),(2, 'beta', 25),(3, NULL, 30),(4, 'alpha', 40)")

  const andRes = await success({
    type: 'browseTable',
    params: {
      ...params('items'),
      filterMode: 'and',
      filters: [
        { col: 'tag', op: 'equals', val: 'alpha' },
        { col: 'score', op: 'gt', val: '20' },
      ],
    },
  })
  assert.deepEqual(andRes.data.rows.map((r) => r[0]), [4])

  const orRes = await success({
    type: 'browseTable',
    params: {
      ...params('items'),
      filterMode: 'or',
      filters: [
        { col: 'tag', op: 'isNull', val: '' },
        { col: 'score', op: 'lt', val: '15' },
      ],
    },
  })
  assert.deepEqual(orRes.data.rows.map((r) => r[0]), [1, 3])

  const neRes = await success({
    type: 'browseTable',
    params: {
      ...params('items'),
      filters: [{ col: 'tag', op: 'notEquals', val: 'alpha' }],
    },
  })
  assert.deepEqual(neRes.data.rows.map((r) => r[0]), [2, 3])
})

test('deleteRows deletes atomically and rolls back on foreign key violation', async () => {
  await fresh()
  await sql('CREATE TABLE parent(id INT PRIMARY KEY); CREATE TABLE child(id INT PRIMARY KEY, pid INT REFERENCES parent(id)); INSERT INTO parent VALUES(1),(2),(3); INSERT INTO child VALUES(10, 2)')
  const page = await success({ type: 'browseTable', params: params('parent') })
  const rid1 = page.data.rowids[0]
  const rid2 = page.data.rowids[1]

  const failed = await send({ type: 'deleteRows', table: 'parent', rowids: [rid1, rid2] })
  assert.equal(failed.ok, false)
  assert.deepEqual(await rows('SELECT id FROM parent ORDER BY id'), [[1], [2], [3]])

  const rid3 = page.data.rowids[2]
  const deleted = await success({ type: 'deleteRows', table: 'parent', rowids: [rid1, rid3] })
  assert.equal(deleted.rowsModified, 2)
  assert.deepEqual(await rows('SELECT id FROM parent ORDER BY id'), [[2]])
})

test('lookupForeignRow returns referenced row details without SQL injection', async () => {
  await success({ type: 'loadSample' })
  const res = await success({ type: 'lookupForeignRow', table: 'users', column: 'id', value: 2 })
  assert.equal(res.table, 'users')
  assert.equal(res.rows.length, 1)
  assert.equal(res.rows[0][1], 'ada_dev')
})

test('nested FilterGroup combines AND and OR with explicit parentheses', async () => {
  await fresh()
  await sql("CREATE TABLE orders(id INT, status TEXT, amount INT, vip INT); INSERT INTO orders VALUES(1, 'paid', 50, 0),(2, 'paid', 200, 0),(3, 'pending', 300, 1),(4, 'refunded', 500, 1)")

  // status = 'paid' AND (amount > 100 OR vip = 1) -> only row 2
  const res1 = await success({
    type: 'browseTable',
    params: {
      ...params('orders'),
      filterGroup: {
        kind: 'group',
        mode: 'and',
        items: [
          { kind: 'rule', col: 'status', op: 'equals', val: 'paid' },
          {
            kind: 'group',
            mode: 'or',
            items: [
              { kind: 'rule', col: 'amount', op: 'gt', val: '100' },
              { kind: 'rule', col: 'vip', op: 'equals', val: '1' },
            ],
          },
        ],
      },
    },
  })
  assert.deepEqual(res1.data.rows.map((r) => r[0]), [2])

  // (status = 'paid' AND amount > 100) OR (status = 'pending' AND vip = 1) -> rows 2, 3
  const res2 = await success({
    type: 'browseTable',
    params: {
      ...params('orders'),
      filterGroup: {
        kind: 'group',
        mode: 'or',
        items: [
          {
            kind: 'group',
            mode: 'and',
            items: [
              { kind: 'rule', col: 'status', op: 'equals', val: 'paid' },
              { kind: 'rule', col: 'amount', op: 'gt', val: '100' },
            ],
          },
          {
            kind: 'group',
            mode: 'and',
            items: [
              { kind: 'rule', col: 'status', op: 'equals', val: 'pending' },
              { kind: 'rule', col: 'vip', op: 'equals', val: '1' },
            ],
          },
        ],
      },
    },
  })
  assert.deepEqual(res2.data.rows.map((r) => r[0]), [2, 3])
})

test('explainQuery classifies SCAN, SEARCH USING INDEX, TEMP B-TREE and handles semicolons safely', async () => {
  await fresh()
  await sql(`
    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL,
      ts INTEGER NOT NULL,
      note TEXT
    );
    INSERT INTO events (kind, ts, note) VALUES
      ('a;b', 100, 'first'),
      ('c', 200, 'second');
  `)

  const scanPlan = await success({
    type: 'explainQuery',
    sql: `-- comment with ; semicolon\nSELECT * FROM "events" WHERE kind = 'a;b' ORDER BY ts DESC;`,
  })
  assert.equal(scanPlan.type, 'queryPlan')
  assert.equal(scanPlan.statements.length, 1)
  const scanNodes = scanPlan.statements[0].nodes
  assert.ok(scanNodes.some((n) => n.kind === 'scan' && n.tableName === 'events'))
  assert.ok(scanNodes.some((n) => n.kind === 'temp'))

  // Ensure explainQuery did not mutate rows
  const countCheck = await success({ type: 'execSql', sql: 'SELECT COUNT(*) FROM events;' })
  assert.equal(countCheck.data.results[0].rows[0][0], 2)

  await sql('CREATE INDEX idx_events_kind_ts ON events(kind, ts DESC);')

  const indexPlan = await success({
    type: 'explainQuery',
    sql: `SELECT * FROM "events" WHERE kind = 'a;b' ORDER BY ts DESC;`,
  })
  assert.equal(indexPlan.type, 'queryPlan')
  assert.equal(indexPlan.statements.length, 1)
  const idxNodes = indexPlan.statements[0].nodes
  assert.ok(
    idxNodes.some(
      (n) => n.kind === 'search' && n.tableName === 'events' && n.indexName === 'idx_events_kind_ts',
    ),
  )
  assert.ok(!idxNodes.some((n) => n.kind === 'temp'))
})

test('analyzeStorage reports page metrics, table ordering, and freelist reclamation after VACUUM', async () => {
  await fresh()
  await sql(`
    CREATE TABLE big_tbl (id INTEGER PRIMARY KEY, payload TEXT);
    CREATE TABLE small_tbl (id INTEGER PRIMARY KEY, tag TEXT);
    INSERT INTO small_tbl (tag) VALUES ('ok');
  `)

  // Insert enough payload to span multiple SQLite pages so DELETE creates freelist pages
  for (let i = 0; i < 40; i++) {
    await sql(`INSERT INTO big_tbl (payload) VALUES ('${'x'.repeat(500)}_${i}');`)
  }

  const initial = await success({ type: 'analyzeStorage' })
  assert.equal(initial.type, 'storageStats')
  assert.ok(initial.stats.pageSize > 0)
  assert.ok(initial.stats.pageCount > 0)
  assert.equal(initial.stats.totalRows, 41)
  assert.ok(initial.stats.totalAllocatedBytes > 20000)
  assert.equal(initial.stats.tables[0].name, 'big_tbl')

  await sql('DELETE FROM big_tbl;')
  const beforeVacuum = await success({ type: 'analyzeStorage' })
  assert.ok(beforeVacuum.stats.freelistPages > 0)
  assert.equal(
    beforeVacuum.stats.reclaimableBytes,
    beforeVacuum.stats.freelistPages * beforeVacuum.stats.pageSize,
  )

  await sql('VACUUM;')
  const afterVacuum = await success({ type: 'analyzeStorage' })
  assert.equal(afterVacuum.stats.freelistPages, 0)
  assert.equal(afterVacuum.stats.reclaimableBytes, 0)
})

test('plan analysis never executes writes or connection PRAGMAs', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INTEGER); INSERT INTO t VALUES(1)')
  const before = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'explainQuery', sql: "UPDATE t SET id=9; DELETE FROM t; SELECT ';'" })
  const blocked = await send({ type: 'explainQuery', sql: 'PRAGMA user_version=7; PRAGMA foreign_keys=OFF;' })
  assert.equal(blocked.ok, false)
  assert.deepEqual(await rows('SELECT * FROM t'), [[1]])
  assert.deepEqual(await rows('PRAGMA user_version; PRAGMA foreign_keys'), [[0]])
  assert.deepEqual((await sql('PRAGMA foreign_keys')).data.results[0].rows, [[1]])
  const after = (await success({ type: 'exportDb' })).buffer
  assert.deepEqual(new Uint8Array(after), new Uint8Array(before))
})

test('plan labels resolve quoted names and aliases and distinguish covering index scans', async () => {
  await fresh()
  await sql('CREATE TABLE "order items"(id INTEGER PRIMARY KEY,kind TEXT); CREATE INDEX "idx order kind" ON "order items"(kind);')
  const plan = await success({ type: 'explainQuery', sql: 'EXPLAIN QUERY PLAN SELECT e.kind FROM "order items" AS e ORDER BY e.kind; SELECT kind FROM "order items" WHERE kind=\'x\'' })
  assert.equal(plan.statements.length, 2)
  const scan = plan.statements[0].nodes.find((n) => n.kind === 'scan')
  assert.equal(scan.tableName, 'order items')
  assert.equal(scan.tableLabel, 'e')
  assert.equal(scan.indexName, 'idx order kind')
  assert.equal(scan.usesIndex, true)
  assert.equal(scan.isCoveringIndex, true)
  const search = plan.statements[1].nodes.find((n) => n.kind === 'search')
  assert.equal(search.tableName, 'order items')
  const mounted = mountComponent(QueryPlanTree, { statements: plan.statements, durationMs: 1 })
  try {
    assert.equal(mounted.state.summary.scan, 0)
    assert.equal(mounted.state.summary.indexScan, 1)
    assert.match(mounted.state.kindLabel(scan), /覆盖索引扫描/)
  } finally { mounted.unmount() }
})

test('plan tree traverses parent links and collapses whole subtrees', () => {
  const nodes = [
    { id: 4, parent: 2, kind: 'scan', tableName: 't', detail: 'SCAN t' },
    { id: 1, parent: 0, kind: 'compound', detail: 'COMPOUND QUERY' },
    { id: 2, parent: 1, kind: 'compound', detail: 'LEFT-MOST SUBQUERY' },
    { id: 3, parent: 1, kind: 'temp', detail: 'USE TEMP B-TREE' },
  ]
  const mounted = mountComponent(QueryPlanTree, { statements: [{ sql: 'SELECT 1', nodes }], durationMs: 0 })
  try {
    assert.deepEqual(mounted.state.treeRows.map((r) => [r.node.id, r.depth]), [[1, 0], [2, 1], [4, 2], [3, 1]])
    mounted.state.toggleNode(2)
    assert.deepEqual(mounted.state.treeRows.map((r) => r.node.id), [1, 2, 3])
    mounted.state.toggleNode(1)
    assert.deepEqual(mounted.state.treeRows.map((r) => r.node.id), [1])
  } finally { mounted.unmount() }
})

test('index modal creates quoted composite partial indexes and rejects global name collisions', async () => {
  await fresh()
  await sql('CREATE TABLE "items table"(id INTEGER PRIMARY KEY,kind TEXT,ts INTEGER)')
  const tables = (await success({ type: 'refreshSchema' })).schema.tables
  const mounted = mountComponent(CreateIndexModal, { open: true, tables, existingIndexNames: [], existingObjectNames: ['items table'] })
  try {
    const state = mounted.state
    assert.equal(state.targetTable, 'items table')
    state.selectedCols = [{ name: 'kind', dir: 'ASC' }, { name: 'ts', dir: 'DESC' }]
    state.indexName = 'items table'
    assert.match(state.validationError, /已存在/)
    state.indexName = 'idx kind ts'
    state.whereClause = 'WHERE kind IS NOT NULL'
    assert.equal(state.validationError, null)
    const result = await success({ type: 'createIndex', sql: state.generatedSql })
    assert.ok(result.schema.indexes.some((ix) => ix.name === 'idx kind ts'))
    const plan = await success({ type: 'explainQuery', sql: 'SELECT * FROM "items table" WHERE kind=\'a\' ORDER BY ts DESC' })
    assert.ok(plan.statements[0].nodes.some((n) => n.indexName === 'idx kind ts'))
  } finally { mounted.unmount() }
})

test('invalid unique index and extra statements roll back the entire index action', async () => {
  await fresh()
  await sql("CREATE TABLE t(n INT); INSERT INTO t VALUES(1),(1)")
  for (const query of ['CREATE UNIQUE INDEX idx ON t(n)', 'CREATE INDEX idx ON t(n); DELETE FROM t;']) {
    const result = await send({ type: 'createIndex', sql: query })
    assert.equal(result.ok, false)
    assert.deepEqual(await rows("SELECT name FROM sqlite_schema WHERE type='index'"), [])
    assert.deepEqual(await rows('SELECT n FROM t'), [[1], [1]])
  }
  await success({ type: 'createIndex', sql: 'CREATE INDEX idx ON t(n)' })
  await sql('DROP INDEX idx')
})

test('view query extraction ignores AS inside names, column lists and comments', () => {
  assert.deepEqual(viewQueryDefinition('CREATE VIEW "report AS archived"("AS", value) /* AS wrong */ AS WITH c AS (SELECT 1) SELECT * FROM c;'), {
    columnsSql: '("AS", value)', query: 'WITH c AS (SELECT 1) SELECT * FROM c',
  })
})

test('view replacement preserves explicit columns, triggers and dependent views', async () => {
  await fresh()
  await sql(`CREATE TABLE t(id INTEGER PRIMARY KEY,n INT); INSERT INTO t VALUES(1,10);
    CREATE VIEW "report AS old"("key",amount) AS SELECT id,n FROM t;
    CREATE VIEW dependent AS SELECT amount FROM "report AS old";
    CREATE TRIGGER report_update INSTEAD OF UPDATE ON "report AS old" BEGIN UPDATE t SET n=NEW.amount WHERE id=OLD."key"; END;`)
  const saved = await success({ type: 'saveView', viewName: 'report AS old', query: '-- comment\nSELECT id,n*2 FROM t;', replaceExisting: true })
  assert.deepEqual(saved.schema.views.find((v) => v.name === 'report AS old').columns.map((c) => c.name), ['key', 'amount'])
  assert.deepEqual(await rows('SELECT * FROM dependent'), [[20]])
  assert.equal(saved.schema.triggers.length, 1)
  await sql('UPDATE "report AS old" SET amount=30 WHERE "key"=1')
  assert.deepEqual(await rows('SELECT n FROM t'), [[30]])
})

test('invalid view replacements leave original definition, triggers and clean state intact', async () => {
  await fresh()
  await sql('CREATE TABLE t(n INT); INSERT INTO t VALUES(1); CREATE VIEW v AS SELECT n FROM t; CREATE TRIGGER v_delete INSTEAD OF DELETE ON v BEGIN DELETE FROM t; END;')
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'views.db' })
  for (const query of ['SELECT FROM t', 'SELECT n FROM absent', 'SELECT * FROM v', 'SELECT n FROM t; DELETE FROM t;']) {
    const result = await send({ type: 'saveView', viewName: 'v', query, replaceExisting: true })
    assert.equal(result.ok, false)
    assert.deepEqual(await rows('SELECT * FROM v'), [[1]])
    const current = await success({ type: 'refreshSchema' })
    assert.equal(current.meta.dirty, false)
    assert.equal(current.schema.triggers.length, 1)
  }
  const duplicate = await send({ type: 'saveView', viewName: 'v', query: 'SELECT 2', replaceExisting: false })
  assert.equal(duplicate.ok, false)
})

test('deleting a view preserves dependent views when deletion would invalidate them', async () => {
  await fresh()
  await sql('CREATE VIEW v AS SELECT 1 AS n; CREATE VIEW dependent AS SELECT n FROM v')
  const blocked = await send({ type: 'dropView', viewName: 'v' })
  assert.equal(blocked.ok, false)
  assert.deepEqual(await rows('SELECT * FROM dependent'), [[1]])
  const first = await success({ type: 'dropView', viewName: 'dependent' })
  assert.deepEqual(first.schema.views.map((v) => v.name), ['v'])
  const second = await success({ type: 'dropView', viewName: 'v' })
  assert.equal(second.schema.views.length, 0)
})

test('view modal initializes editing and emits a structured, atomic save request', () => {
  const events = []
  const mounted = mountComponent(CreateViewModal, {
    open: true, existingTableAndIndexNames: ['t'], existingViewNames: ['v'], initialName: 'v',
    initialSelectSql: '/* saved query */ SELECT 1', initialColumnsSql: '(number)',
    onCreate: (payload) => events.push(payload),
  })
  try {
    assert.equal(mounted.state.validationError, null)
    assert.ok(mounted.state.generatedSql.includes('CREATE VIEW "v"(number)'))
    mounted.state.handleCreate()
    assert.deepEqual(events, [{ viewName: 'v', query: '/* saved query */ SELECT 1', replaceExisting: true }])
  } finally { mounted.unmount() }
})

test('storage accounts for empty databases, index pages and generated virtual columns', async () => {
  await fresh()
  const empty = (await success({ type: 'analyzeStorage' })).stats
  assert.equal(empty.fileBytes, empty.pageCount * empty.pageSize)
  assert.equal(empty.totalAllocatedBytes, 0)
  assert.equal(empty.systemBytes, empty.fileBytes)
  await sql('CREATE TABLE t(n INTEGER,payload BLOB,g BLOB GENERATED ALWAYS AS(zeroblob(100000)) VIRTUAL); INSERT INTO t VALUES(1,zeroblob(12000)); CREATE INDEX idx ON t(payload)')
  const stats = (await success({ type: 'analyzeStorage' })).stats
  const t = stats.tables.find((item) => item.name === 't')
  assert.ok(t.tableBytes >= 12000)
  assert.ok(t.indexBytes >= 12000)
  assert.ok(t.allocatedBytes < 100000)
  assert.equal(stats.totalAllocatedBytes + stats.systemBytes + stats.reclaimableBytes, stats.fileBytes)
})

test('storage visits interior pages, overflow chains, WITHOUT ROWID tables and auto-vacuum pointer maps', async () => {
  await fresh()
  await sql(`PRAGMA page_size=512; PRAGMA auto_vacuum=INCREMENTAL; VACUUM;
    CREATE TABLE t(k TEXT PRIMARY KEY, payload BLOB) WITHOUT ROWID;
    WITH RECURSIVE r(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM r WHERE n<120)
    INSERT INTO t SELECT printf('%04d',n),zeroblob(2000) FROM r;
    CREATE INDEX idx_payload ON t(payload);`)
  const stats = (await success({ type: 'analyzeStorage' })).stats
  assert.equal(stats.pageSize, 512)
  assert.equal(stats.totalRows, 120)
  assert.ok(stats.tableBytes > 240000)
  assert.ok(stats.indexBytes > 240000)
  assert.equal(stats.tableBytes + stats.indexBytes + stats.systemBytes + stats.reclaimableBytes, stats.fileBytes)
  assert.ok(stats.systemBytes > 512)
  const bytes = new Uint8Array((await success({ type: 'exportDb' })).buffer)
  assert.throws(() => measureStorageRoots(bytes, [{ name: 'corrupt', rootPage: stats.pageCount + 1 }]), /页引用/)
})

test('65536-byte pages and negative rowids are measured without treating 64-bit keys as sizes', async () => {
  await fresh()
  await sql("PRAGMA page_size=65536; VACUUM; CREATE TABLE t(id INTEGER PRIMARY KEY,n BLOB); INSERT INTO t VALUES(-9223372036854775808,zeroblob(140000))")
  const stats = (await success({ type: 'analyzeStorage' })).stats
  assert.equal(stats.pageSize, 65536)
  assert.ok(stats.tableBytes >= 140000)
  assert.equal(stats.tableBytes + stats.systemBytes, stats.fileBytes)
})

test('workbench refreshes plans after index creation, manages views and invalidates storage after writes', async () => {
  await fresh()
  await sql("CREATE TABLE events(id INTEGER PRIMARY KEY,kind TEXT); INSERT INTO events VALUES(1,'a')")
  const buffer = (await success({ type: 'exportDb' })).buffer
  const workbench = mountWorkbench()
  try {
    const { state } = workbench
    const opened = await state.callWorker({ type: 'openBuffer', buffer, filename: 'workflow.db' })
    state.applySqlDatabaseState(opened.meta, opened.schema)
    state.prefs.tab = 'sql'
    state.sqlText = "SELECT * FROM events WHERE kind='a'"
    await nextTick()
    await state.analyzeSqlPlan()
    assert.ok(state.sqlPlan.statements[0].nodes.some((n) => n.kind === 'scan'))
    await state.handleCreateIndex({ tableName: 'events', indexName: 'idx_kind', sql: 'CREATE INDEX idx_kind ON events(kind)' })
    assert.ok(state.sqlPlan.statements[0].nodes.some((n) => n.kind === 'search' && n.indexName === 'idx_kind'))
    await state.handleDropIndex('idx_kind')
    assert.equal(state.sqlPlan, null)
    await state.handleCreateView({ viewName: 'v_events', query: 'SELECT * FROM events', replaceExisting: false })
    assert.equal(state.activeTable, 'v_events')
    assert.equal(state.browseData.table, 'v_events')
    assert.equal(state.prefs.tab, 'browse')
    state.openCreateView(state.activeTableMeta)
    assert.equal(state.editViewInitial.sql, 'SELECT * FROM events')
    await state.handleCreateView({ viewName: 'v_events', query: 'SELECT * FROM events WHERE id=1', replaceExisting: true })
    await state.handleDropView('v_events')
    assert.equal(state.dbSchema.views.length, 0)
    state.prefs.tab = 'schema'
    state.schemaSubTab = 'storage'
    await nextTick()
    await state.loadStorageStats()
    assert.equal(state.storageStats.totalRows, 1)
    state.sqlText = "INSERT INTO events VALUES(2,'b')"
    await state.runSql()
    await nextTick()
    await new Promise(setImmediate)
    assert.equal(state.storageStats.totalRows, 2)
    assert.equal(state.dbMeta.fileBytes, state.storageStats.fileBytes)
  } finally { workbench.unmount() }
})

test('a delayed storage result cannot repopulate a closed database', async () => {
  await fresh()
  await sql('CREATE TABLE t(id INT)')
  const buffer = (await success({ type: 'exportDb' })).buffer
  const workbench = mountWorkbench()
  try {
    const { state } = workbench
    const opened = await state.callWorker({ type: 'openBuffer', buffer, filename: 'delayed.db' })
    state.applySqlDatabaseState(opened.meta, opened.schema)
    state.prefs.tab = 'browse'
    await nextTick()
    workbench.holdStorage()
    const pending = state.loadStorageStats()
    await new Promise(setImmediate)
    await state.closeDatabase()
    workbench.releaseStorage()
    await pending
    assert.equal(state.storageStats, null)
    assert.equal(state.dbMeta, null)
    assert.equal(state.storageLoading, false)
  } finally { workbench.unmount() }
})

async function viewBuilderSchema() {
  await fresh()
  await sql(`CREATE TABLE customers(id INTEGER PRIMARY KEY,name TEXT,region TEXT);
    CREATE TABLE orders(id INTEGER PRIMARY KEY,customer_id INTEGER REFERENCES customers(id),total INTEGER,note TEXT);
    INSERT INTO customers VALUES(1,'Alice','east'),(2,'Bob','west');
    WITH RECURSIVE r(n) AS(VALUES(1) UNION ALL SELECT n+1 FROM r WHERE n<25)
    INSERT INTO orders SELECT n,CASE WHEN n%2=0 THEN 2 ELSE 1 END,n*10,'note '||n FROM r;`)
  return (await success({ type: 'refreshSchema' })).schema.tables
}

test('new views automatically select the current table, all fields and a unique name without a row limit', async () => {
  const tables = await viewBuilderSchema()
  const events = []
  const mounted = mountComponent(CreateViewModal, { open: true, tables, defaultTable: 'orders', existingTableAndIndexNames: ['customers', 'orders'], existingViewNames: ['v_orders'], onCreate: (payload) => events.push(payload) })
  try {
    const { state } = mounted
    assert.equal(state.mode, 'visual')
    assert.equal(state.draft.table, 'orders')
    assert.equal(state.viewName, 'v_orders_2')
    assert.equal(state.draft.fields.length, 4)
    assert.equal(state.validationError, null)
    assert.equal(state.draft.limit, null)
    state.handleCreate()
    await success({ type: 'saveView', ...events[0] })
    assert.deepEqual(await rows('SELECT count(*) FROM v_orders_2'), [[25]])
    state.selectMainTable('customers')
    assert.equal(state.viewName, 'v_customers')
    assert.equal(state.draft.fields.length, 3)
  } finally { mounted.unmount() }
})

test('foreign-key joins automatically fill both sides and avoid duplicate output column names', async () => {
  const tables = await viewBuilderSchema()
  const mounted = mountComponent(CreateViewModal, { open: true, tables, defaultTable: 'orders', existingTableAndIndexNames: [], existingViewNames: [] })
  try {
    const { state } = mounted
    const suggestion = state.suggestions.find((s) => s.table === 'customers')
    assert.deepEqual(suggestion.pairs, [{ source: 0, column: 'customer_id', target: 'id' }])
    state.addJoin(suggestion)
    assert.equal(state.draft.fields.find((f) => f.source === 1 && f.column === 'id').alias, 'customers_id')
    state.draft.conditions.push({ source: 1, column: 'name', op: 'equals', value: 'Alice', valueType: 'text' })
    state.draft.sort.push({ source: 0, column: 'total', direction: 'DESC' })
    const query = state.currentQuery
    assert.deepEqual(parseViewQuery(query, tables), JSON.parse(JSON.stringify(state.draft)))
    const preview = await success({ type: 'previewView', query })
    assert.equal(preview.data.rows.length, 10)
    assert.equal(preview.data.truncated, true)
    assert.deepEqual(preview.data.rows[0], [25, 1, 250, 'note 25', 1, 'Alice', 'east'])
    assert.equal(new Set(preview.data.columns).size, preview.data.columns.length)
    state.removeJoin(1)
    assert.equal(state.draft.fields.length, 4)
    assert.equal(state.draft.conditions.length, 0)
  } finally { mounted.unmount() }
})

test('visual aggregation generates grouping and restores the same configuration for editing', async () => {
  const tables = await viewBuilderSchema()
  const mounted = mountComponent(CreateViewModal, { open: true, tables, defaultTable: 'orders', existingTableAndIndexNames: [], existingViewNames: [] })
  try {
    const { state } = mounted
    state.selectAllFields(0, false)
    state.toggleField(0, 'customer_id')
    state.toggleField(0, 'total')
    state.changeAggregate(state.fieldFor(0, 'total'), 'SUM')
    state.toggleCount()
    state.addSort()
    const query = state.currentQuery
    const preview = await success({ type: 'previewView', query })
    assert.deepEqual(preview.data.columns, ['customer_id', 'sum_total', '记录数'])
    assert.deepEqual(preview.data.rows, [[1, 1690, 13], [2, 1560, 12]])
    const restored = parseViewQuery(query, tables)
    assert.deepEqual(restored, JSON.parse(JSON.stringify(state.draft)))
    const edited = mountComponent(CreateViewModal, { open: true, tables, initialName: 'v_totals', initialSelectSql: query, existingTableAndIndexNames: [], existingViewNames: ['v_totals'] })
    try {
      assert.equal(edited.state.mode, 'visual')
      assert.equal(edited.state.currentQuery, query)
    } finally { edited.unmount() }
  } finally { mounted.unmount() }
})

test('visual filters escape quotes and LIKE wildcards and preserve 64-bit numeric boundaries', async () => {
  await fresh()
  await sql("CREATE TABLE t(id INTEGER,note TEXT); INSERT INTO t VALUES(9007199254740993,'O''Brien_100%'),(9007199254740992,'other')")
  const tables = (await success({ type: 'refreshSchema' })).schema.tables
  const draft = {
    table: 't', fields: [{ source: 0, column: 'id', alias: 'id', aggregate: '' }], joins: [],
    conditions: [{ source: 0, column: 'id', op: 'gt', value: '9007199254740992', valueType: 'number' }, { source: 0, column: 'note', op: 'contains', value: "O'Brien_100%", valueType: 'text' }], conditionMode: 'AND', sort: [], distinct: true, limit: null,
  }
  const query = buildViewQuery(draft)
  assert.deepEqual((await success({ type: 'previewView', query })).data.rows, [[9007199254740993n]])
  assert.deepEqual(parseViewQuery(query, tables), draft)
  draft.conditions = [{ source: 0, column: 'id', op: 'notEquals', value: '1.25', valueType: 'number' }]
  assert.deepEqual(parseViewQuery(buildViewQuery(draft), tables), draft)
})

test('join suggestions include reverse, composite and implicit primary-key relationships', async () => {
  await fresh()
  await sql('CREATE TABLE parent(a INT,b INT,PRIMARY KEY(a,b)); CREATE TABLE child(x INT,y INT,FOREIGN KEY(x,y) REFERENCES parent);')
  const tables = (await success({ type: 'refreshSchema' })).schema.tables
  const outbound = suggestViewJoins([{ id: 0, table: 'child' }], tables).find((j) => j.table === 'parent')
  assert.deepEqual(outbound.pairs, [{ source: 0, column: 'x', target: 'a' }, { source: 0, column: 'y', target: 'b' }])
  const reverse = suggestViewJoins([{ id: 0, table: 'parent' }], tables).find((j) => j.table === 'child')
  assert.deepEqual(reverse.pairs, [{ source: 0, column: 'a', target: 'x' }, { source: 0, column: 'b', target: 'y' }])
})

test('complex SQL and constant expressions stay intact until users explicitly reset the visual configuration', async () => {
  const tables = await viewBuilderSchema()
  assert.equal(parseViewQuery("SELECT 'id' FROM orders", tables), null)
  const query = 'WITH x AS (SELECT * FROM orders) SELECT * FROM x'
  const mounted = mountComponent(CreateViewModal, { open: true, tables, initialName: 'complex', initialSelectSql: query, existingTableAndIndexNames: [], existingViewNames: ['complex'] })
  try {
    const { state } = mounted
    assert.equal(state.mode, 'sql')
    state.switchMode('visual')
    assert.equal(state.mode, 'sql')
    assert.equal(state.currentQuery, query)
    assert.equal(state.confirmVisualReset, true)
    state.resetToVisual()
    assert.equal(state.mode, 'visual')
  } finally { mounted.unmount() }
})

test('view preview returns at most ten rows without changing the database', async () => {
  await viewBuilderSchema()
  const buffer = (await success({ type: 'exportDb' })).buffer
  await success({ type: 'openBuffer', buffer, filename: 'preview.db' })
  const data = await success({ type: 'previewView', query: '-- query\nSELECT * FROM orders; -- trailing comment' })
  assert.equal(data.data.rows.length, 10)
  for (const query of ['DELETE FROM orders', 'PRAGMA foreign_keys=OFF', 'SELECT 1; DELETE FROM orders;']) {
    assert.equal((await send({ type: 'previewView', query })).ok, false)
  }
  assert.equal((await success({ type: 'refreshSchema' })).meta.dirty, false)
  assert.deepEqual(await rows('SELECT count(*) FROM orders'), [[25]])
})

test('changing the main table clears dependent fields and preserves a custom view name', async () => {
  const tables = await viewBuilderSchema()
  const mounted = mountComponent(CreateViewModal, { open: true, tables, defaultTable: 'orders', existingTableAndIndexNames: [], existingViewNames: [] })
  try {
    const { state } = mounted
    state.addJoin(state.suggestions.find((s) => s.table === 'customers'))
    state.addCondition()
    state.addSort()
    state.viewName = 'daily_report'
    state.nameEdited = true
    state.selectMainTable('customers')
    assert.equal(state.viewName, 'daily_report')
    assert.equal(state.draft.joins.length, 0)
    assert.equal(state.draft.conditions.length, 0)
    assert.equal(state.draft.sort.length, 0)
    assert.deepEqual(state.draft.fields.map((f) => f.column), ['id', 'name', 'region'])
    state.selectAllFields(0, false)
    assert.match(state.validationError, /至少选择/)
    state.toggleCount()
    assert.equal(state.validationError, null)
    assert.deepEqual((await success({ type: 'previewView', query: state.currentQuery })).data.rows, [[2]])
  } finally { mounted.unmount() }
})

test('foreign-key suggestions use the actual schema casing in dropdown selections', async () => {
  await fresh()
  await sql('CREATE TABLE Parent(ID INTEGER PRIMARY KEY); CREATE TABLE Child(ParentID INT REFERENCES Parent(id));')
  const tables = (await success({ type: 'refreshSchema' })).schema.tables
  assert.deepEqual(suggestViewJoins([{ id: 0, table: 'Child' }], tables)[0].pairs, [{ source: 0, column: 'ParentID', target: 'ID' }])
})

const { getErRelations, layoutErTables, getErEdges, getErBounds, renderErSvg, getErPngSize, erCardHeight, ER_CARD_WIDTH } = await server.ssrLoadModule('/src/tools/json/sqlite/erDiagram.ts')
const { default: SchemaErView } = await server.ssrLoadModule('/src/tools/json/sqlite/SchemaErView.vue')

async function erSchema() {
  await fresh()
  await sql(`
    CREATE TABLE Parent(ID INTEGER PRIMARY KEY);
    CREATE TABLE many(parent_id INT REFERENCES parent(id) ON DELETE CASCADE);
    CREATE TABLE one(parent_id INT UNIQUE REFERENCES Parent ON DELETE SET NULL);
    CREATE TABLE pk(parent_id INT PRIMARY KEY REFERENCES Parent);
    CREATE TABLE partial(parent_id INT REFERENCES Parent, enabled INT);
    CREATE UNIQUE INDEX partial_key ON partial(parent_id) WHERE enabled=1;
    CREATE TABLE wider(parent_id INT REFERENCES Parent, other INT, UNIQUE(parent_id,other));
    CREATE TABLE pair(a INT,b INT,PRIMARY KEY(a,b));
    CREATE TABLE composite(x INT,y INT, UNIQUE(x,y), FOREIGN KEY(x,y) REFERENCES pair ON DELETE RESTRICT);
    CREATE TABLE composite_many(x INT,y INT, FOREIGN KEY(x,y) REFERENCES pair(a,b));
    CREATE TABLE expression(parent_id INT REFERENCES Parent);
    CREATE UNIQUE INDEX expression_key ON expression(abs(parent_id));
  `)
  return (await success({ type: 'refreshSchema' })).schema.tables
}

test('ER cardinality respects unique/primary keys, partial indexes and composite FK grouping', async () => {
  const tables = await erSchema()
  const relations = getErRelations(tables)
  const byChild = new Map(relations.map((r) => [r.fromTable, r]))
  assert.equal(relations.length, 8)
  for (const name of ['one', 'pk', 'composite']) assert.equal(byChild.get(name).cardinality, '1:1', name)
  for (const name of ['many', 'partial', 'wider', 'composite_many', 'expression']) assert.equal(byChild.get(name).cardinality, '1:N', name)
  assert.equal(tables.find((t) => t.name === 'partial').indexes[0].partial, true)
  assert.deepEqual(byChild.get('composite').pairs, [{ from: 'x', to: 'a' }, { from: 'y', to: 'b' }])
  assert.equal(byChild.get('many').toTable, 'Parent')
  assert.deepEqual(byChild.get('many').pairs, [{ from: 'parent_id', to: 'ID' }])
  assert.equal(byChild.get('many').onDelete, 'CASCADE')
})

test('ER topology puts dependencies in earlier layers, orders siblings and handles cycles without overlap', async () => {
  await fresh()
  await sql(`CREATE TABLE p1(id INTEGER PRIMARY KEY); CREATE TABLE p2(id INTEGER PRIMARY KEY);
    CREATE TABLE c2(id INTEGER PRIMARY KEY, p INT REFERENCES p2);
    CREATE TABLE c1(id INTEGER PRIMARY KEY, p INT REFERENCES p1);
    CREATE TABLE leaf(p INT REFERENCES c1);
    CREATE TABLE cycle_a(id INTEGER PRIMARY KEY, b INT REFERENCES cycle_b);
    CREATE TABLE cycle_b(id INTEGER PRIMARY KEY, a INT REFERENCES cycle_a);
    CREATE TABLE self(id INTEGER PRIMARY KEY, p INT REFERENCES self);
    CREATE TABLE detached(id INT);
    CREATE TABLE dangling(id INT REFERENCES absent);
  `)
  const tables = (await success({ type: 'refreshSchema' })).schema.tables
  const positions = layoutErTables(tables)
  for (const [parent, child] of [['p1', 'c1'], ['p2', 'c2'], ['c1', 'leaf']]) assert.ok(positions[parent].x < positions[child].x)
  assert.equal(Math.sign(positions.p1.y - positions.p2.y), Math.sign(positions.c1.y - positions.c2.y))
  assert.equal(positions.cycle_a.x, positions.cycle_b.x)
  for (const a of tables) for (const b of tables) {
    if (a.name === b.name) continue
    const p = positions[a.name], q = positions[b.name]
    assert.ok(p.x + ER_CARD_WIDTH <= q.x || q.x + ER_CARD_WIDTH <= p.x || p.y + erCardHeight(a) <= q.y || q.y + erCardHeight(b) <= p.y)
  }
  assert.deepEqual(layoutErTables(tables), positions)
  const edges = getErEdges(tables, positions)
  const bounds = getErBounds(tables, positions, edges)
  assert.ok(edges.every((e) => !/NaN|undefined/.test(e.path) && e.labelX + e.labelWidth / 2 < bounds.width))
  assert.ok(edges.some((e) => e.fromTable === 'self' && e.toTable === 'self'))
})

test('ER SVG escapes identifiers, retains manual positions and supports theme, transparent and solid backgrounds', async () => {
  await fresh()
  await sql(`CREATE TABLE "a<&\"\"b"("x<&\"\"y" INT PRIMARY KEY); CREATE TABLE child(p INT REFERENCES "a<&\"\"b" ON DELETE CASCADE);`)
  const tables = (await success({ type: 'refreshSchema' })).schema.tables
  const positions = layoutErTables(tables)
  positions.child = { x: 912, y: 800 }
  const palette = { background: '#111111', surface: '#222222', header: '#333333', line: '#444444', ink: '#ffffff', muted: '#eeeeee', accent: '#ff0000' }
  const svg = renderErSvg(tables, positions, palette, palette.background)
  assert.match(svg, /a&lt;&amp;&quot;b/)
  assert.match(svg, /x&lt;&amp;&quot;y/)
  assert.match(svg, /translate\(912 800\)/)
  assert.match(svg, /ON DELETE CASCADE/)
  assert.match(svg, /1:N/)
  assert.match(svg, /width="100%" height="100%" fill="#111111"/)
  assert.doesNotMatch(svg, /foreignObject|var\(--|<script|<image/)
  assert.doesNotMatch(renderErSvg(tables, positions, palette, null), /width="100%" height="100%"/)
  assert.match(renderErSvg(tables, positions, palette, '#abcdef'), /width="100%" height="100%" fill="#abcdef"/)
  const bounds = getErBounds(tables, positions, getErEdges(tables, positions))
  assert.ok(bounds.width > 912 + ER_CARD_WIDTH && bounds.height > 800 + erCardHeight(tables.find((t) => t.name === 'child')))
  assert.deepEqual(getErPngSize(500, 300), { width: 1500, height: 900, scale: 3 })
  const large = getErPngSize(40_000, 30_000)
  assert.ok(large.width <= 16384 && large.height <= 16384 && large.width * large.height <= 32_000_000)
})

test('ER search cycles through tables, pans without browsing, and dragging uses the current zoom', async () => {
  const tables = await erSchema()
  const originalWindow = globalThis.window
  const listeners = new Map()
  globalThis.window = { addEventListener: (event, fn) => listeners.set(event, fn), removeEventListener: (event) => listeners.delete(event) }
  const events = []
  const mounted = mountComponent(SchemaErView, { tables, activeTable: 'Parent', onSelectTable: (name) => events.push(name) })
  try {
    const { state } = mounted
    state.viewport = erViewport(400, 300)
    state.search = 'composite'
    await nextTick(); await nextTick()
    assert.equal(state.searchMatches.length, 2)
    const initial = state.focusedTable
    state.focusSearchResult(1)
    assert.notEqual(state.focusedTable, initial)
    state.focusSearchResult(1)
    assert.equal(state.focusedTable, initial)
    const table = tables.find((t) => t.name === initial)
    assert.equal(state.pan.x + (state.positions[initial].x + ER_CARD_WIDTH / 2) * state.zoom, 200)
    assert.equal(state.pan.y + (state.positions[initial].y + erCardHeight(table) / 2) * state.zoom, 150)
    assert.deepEqual(events, [])
    state.zoom = 0.5
    const original = { ...state.positions.Parent }
    state.onCanvasPointerDown(erPointer(1, 10, 10, { table: 'Parent' }))
    state.onCanvasPointerMove(erPointer(1, 60, 35))
    assert.equal(state.positions.Parent.x, original.x + 100)
    assert.equal(state.positions.Parent.y, original.y + 50)
    assert.ok(listeners.has('pointercancel'))
    state.resetLayout()
    assert.deepEqual(state.positions.Parent, original)
    state.search = 'no table matches'
    await nextTick()
    assert.equal(state.focusedTable, null)
  } finally {
    mounted.unmount()
    assert.equal(listeners.size, 0)
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})

test('ER skip-layer links bypass intermediate cards and remain within export bounds', async () => {
  await fresh()
  await sql(`CREATE TABLE root(id INTEGER PRIMARY KEY);
    CREATE TABLE middle(id INTEGER PRIMARY KEY, parent INT REFERENCES root);
    CREATE TABLE leaf(parent INT REFERENCES middle, root_id INT REFERENCES root);`)
  const tables = (await success({ type: 'refreshSchema' })).schema.tables
  const positions = layoutErTables(tables)
  const edges = getErEdges(tables, positions)
  const link = edges.find((e) => e.fromTable === 'leaf' && e.toTable === 'root')
  const bottom = Math.max(...tables.map((t) => positions[t.name].y + erCardHeight(t)))
  assert.ok(link.labelY > bottom)
  assert.match(link.path, / Q /)
  assert.ok(getErBounds(tables, positions, edges).height > link.labelY + 23)
})


function erViewport(width = 800, height = 600) {
  return {
    clientWidth: width, clientHeight: height,
    getBoundingClientRect: () => ({ left: 100, top: 50 }),
    setPointerCapture() {}, releasePointerCapture() {}, addEventListener() {}, removeEventListener() {},
  }
}
function erPointer(id, x, y, { table = null, button = 0, interactive = false } = {}) {
  return {
    pointerId: id, clientX: x, clientY: y, button,
    target: { closest: (selector) => selector === '[data-er-drag]' && table ? { dataset: { erDrag: table } } : selector === 'button' && interactive ? {} : null },
    preventDefault() {},
  }
}
async function mountErGestures() {
  const tables = await erSchema()
  const originalWindow = globalThis.window
  const listeners = new Map()
  globalThis.window = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name) => listeners.delete(name) }
  const mounted = mountComponent(SchemaErView, { tables, activeTable: 'Parent' })
  mounted.state.viewport = erViewport()
  await nextTick(); await nextTick()
  mounted.state.zoom = 1
  mounted.state.pan = { x: 0, y: 0 }
  return { state: mounted.state, listeners, unmount() {
    mounted.unmount()
    assert.equal(listeners.size, 0)
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  } }
}

test('ER camera zoom anchors the same world point, clamps limits and does not snap to search results', async () => {
  const mounted = await mountErGestures()
  try {
    const { state } = mounted
    state.search = 'Parent'
    await nextTick(); await nextTick()
    const point = { x: 315, y: 210 }
    const world = { x: (point.x - state.pan.x) / state.zoom, y: (point.y - state.pan.y) / state.zoom }
    state.zoomAt(2, point)
    await nextTick()
    assert.equal(state.zoom, 2)
    assert.ok(Math.abs(state.pan.x + world.x * state.zoom - point.x) < 1e-9)
    assert.ok(Math.abs(state.pan.y + world.y * state.zoom - point.y) < 1e-9)
    state.zoomAt(100, point)
    assert.equal(state.zoom, 3)
    state.zoomAt(0.001, point)
    assert.equal(state.zoom, 0.2)
    state.fitToView()
    assert.ok(state.zoom >= 0.2 && state.zoom <= 1)
    assert.ok(Math.abs(state.pan.x + state.canvasBounds.width * state.zoom / 2 - 400) < 1e-9)
  } finally { mounted.unmount() }
})

test('ER blank-canvas and middle-button pans preserve nodes, while clicks and cancelled gestures remain safe', async () => {
  const mounted = await mountErGestures()
  try {
    const { state, listeners } = mounted
    const positions = JSON.stringify(state.positions)
    state.onCanvasPointerDown(erPointer(1, 200, 200))
    state.onCanvasPointerMove(erPointer(1, 280, 240))
    assert.deepEqual(state.pan, { x: 80, y: 40 })
    assert.equal(state.isPanning, true)
    state.onCanvasPointerEnd(erPointer(1, 280, 240))
    assert.equal(listeners.size, 0)
    let suppressed = false
    state.onCanvasClick({ preventDefault() { suppressed = true }, stopPropagation() {} })
    assert.equal(suppressed, true)
    state.onCanvasPointerDown(erPointer(2, 100, 100, { table: 'Parent', interactive: true }))
    state.onCanvasPointerEnd(erPointer(2, 100, 100))
    suppressed = false
    state.onCanvasClick({ preventDefault() { suppressed = true }, stopPropagation() {} })
    assert.equal(suppressed, false)
    const original = { ...state.positions.Parent }
    state.onCanvasPointerDown(erPointer(4, 100, 100, { table: 'Parent', interactive: true }))
    state.onCanvasPointerMove(erPointer(4, 101, 101))
    assert.deepEqual(state.positions.Parent, original)
    state.onCanvasPointerMove(erPointer(4, 120, 110))
    assert.deepEqual(state.positions.Parent, { x: original.x + 20, y: original.y + 10 })
    state.onCanvasPointerEnd(erPointer(4, 120, 110))
    state.onCanvasClick({ preventDefault() { suppressed = true }, stopPropagation() {} })
    assert.equal(suppressed, true)
    state.positions.Parent = original
    state.onCanvasPointerDown(erPointer(3, 100, 100, { table: 'Parent', button: 1 }))
    state.onCanvasPointerMove(erPointer(3, 120, 110))
    assert.deepEqual(state.pan, { x: 100, y: 50 })
    assert.equal(JSON.stringify(state.positions), positions)
    listeners.get('blur')()
    state.onCanvasPointerMove(erPointer(3, 300, 300))
    assert.deepEqual(state.pan, { x: 100, y: 50 })
    assert.equal(state.isPanning, false)
    assert.equal(listeners.size, 0)
  } finally { mounted.unmount() }
})

test('ER two-pointer pinch preserves its center, transitions to one-finger pan and never resumes a node drag', async () => {
  const mounted = await mountErGestures()
  try {
    const { state, listeners } = mounted
    const positions = JSON.stringify(state.positions)
    state.onCanvasPointerDown(erPointer(1, 200, 200, { table: 'Parent' }))
    state.onCanvasPointerDown(erPointer(2, 300, 200, { table: 'Parent', interactive: true }))
    state.onCanvasPointerMove(erPointer(2, 400, 200))
    assert.equal(state.zoom, 2)
    // Viewport offset is (100,50); the original midpoint world point was (150,150).
    assert.deepEqual(state.pan, { x: -100, y: -150 })
    assert.equal(150 * state.zoom + state.pan.x, 200)
    state.onCanvasPointerEnd(erPointer(2, 400, 200))
    state.onCanvasPointerMove(erPointer(1, 225, 215))
    assert.deepEqual(state.pan, { x: -75, y: -135 })
    assert.equal(JSON.stringify(state.positions), positions)
    listeners.get('pointercancel')()
    assert.equal(state.isPanning, false)
    state.onCanvasPointerMove(erPointer(1, 500, 500))
    assert.deepEqual(state.pan, { x: -75, y: -135 })
  } finally { mounted.unmount() }
})

test('ER wheel normalizes pan deltas, modifier zoom anchors the cursor and native trackpad gestures avoid double zoom', async () => {
  const mounted = await mountErGestures()
  try {
    const { state } = mounted
    const wheel = { deltaMode: 0, deltaX: 30, deltaY: 40, shiftKey: false, ctrlKey: false, metaKey: false, clientX: 300, clientY: 250 }
    state.onCanvasWheel(wheel)
    assert.deepEqual(state.pan, { x: -30, y: -40 })
    state.onCanvasWheel({ ...wheel, deltaMode: 1, deltaX: 0, deltaY: 2, shiftKey: true })
    assert.deepEqual(state.pan, { x: -62, y: -40 })
    const world = { x: (200 - state.pan.x) / state.zoom, y: (200 - state.pan.y) / state.zoom }
    state.onCanvasWheel({ ...wheel, deltaY: -20, ctrlKey: true })
    assert.ok(state.zoom > 1)
    assert.ok(Math.abs(state.pan.x + world.x * state.zoom - 200) < 1e-9)
    assert.ok(Math.abs(state.pan.y + world.y * state.zoom - 200) < 1e-9)
    const start = state.zoom
    state.onTrackpadGestureStart({ clientX: 300, clientY: 250, preventDefault() {} })
    state.onTrackpadGestureChange({ scale: 1.5, preventDefault() {} })
    assert.equal(state.zoom, start * 1.5)
    state.onCanvasWheel({ ...wheel, ctrlKey: true })
    assert.equal(state.zoom, start * 1.5)
    state.onTrackpadGestureChange({ scale: NaN, preventDefault() {} })
    assert.equal(state.zoom, start * 1.5)
    state.onTrackpadGestureEnd()
    state.onCanvasWheel({ ...wheel, ctrlKey: true })
    assert.ok(state.zoom < start * 1.5)
  } finally { mounted.unmount() }
})

const querySql = await server.ssrLoadModule('/src/tools/json/sqlite/querySql.ts')

test('querySql builds executable browse SELECT SQL matching Worker browseTable filters, sorting and columns', async () => {
  await fresh()
  await sql(`
    CREATE TABLE items (id INTEGER PRIMARY KEY, tag TEXT, big INTEGER, note TEXT);
    INSERT INTO items VALUES
      (1, 'alpha_100%', 9007199254740992, 'first'),
      (2, 'alpha_100%', 9007199254740993, 'second'),
      (3, 'beta', 9007199254740995, NULL);
  `)

  const filterGroup = {
    mode: 'and',
    items: [
      { col: 'big', op: 'gt', val: '9007199254740992' },
      {
        kind: 'group',
        mode: 'or',
        items: [
          { col: 'tag', op: 'contains', val: '100%' },
          { col: 'note', op: 'isNull', val: '' },
        ],
      },
    ],
  }

  const browseRes = await success({
    type: 'browseTable',
    params: {
      table: 'items',
      page: 1,
      pageSize: 10,
      sortCol: 'id',
      sortDir: 'desc',
      filterCol: '__all__',
      filterOp: 'contains',
      filterVal: '',
      filterGroup,
    },
  })

  const generated = querySql.buildBrowseSelectSql({
    table: 'items',
    allColumns: ['id', 'tag', 'big', 'note'],
    visibleColumns: ['id', 'big'],
    filterCol: '__all__',
    filterOp: 'contains',
    filterVal: '',
    filterGroup,
    sortCol: 'id',
    sortDir: 'desc',
    limit: 10,
    offset: 0,
  })

  const execRes = await success({ type: 'execSql', sql: generated })
  assert.deepEqual(execRes.data.results[0].columns, ['id', 'big'])
  assert.deepEqual(execRes.data.results[0].rows, browseRes.data.rows.map((r) => [r[0], r[2]]))
})

test('querySql generates valid INSERT, UPDATE, DELETE and ALTER SQL with BLOB, BigInt and PK precision', async () => {
  await fresh()
  await sql(`
    CREATE TABLE docs (
      org TEXT NOT NULL,
      doc_id INTEGER NOT NULL,
      big_ref INTEGER,
      payload BLOB,
      PRIMARY KEY (org, doc_id)
    );
  `)
  const schema = (await success({ type: 'refreshSchema' })).schema.tables.find((t) => t.name === 'docs')

  const blob = new Uint8Array([0xde, 0xad, 0xbe, 0xef])
  const insertSql = querySql.buildInsertRowSql('docs', [
    { column: 'org', value: "O'Brien" },
    { column: 'doc_id', value: 1 },
    { column: 'big_ref', value: 9007199254740993n },
    { column: 'payload', value: blob },
  ])
  await sql(insertSql)

  const whereSql = querySql.buildRowWhereCondition(schema, ['org', 'doc_id', 'big_ref', 'payload'], ["O'Brien", 1, 9007199254740993n, blob], '1')
  const updateSql = querySql.buildUpdateRowSql('docs', [{ column: 'big_ref', value: 9007199254740995n }], whereSql)
  await sql(updateSql)
  assert.deepEqual(await rows('SELECT big_ref, hex(payload) FROM docs'), [[9007199254740995n, 'DEADBEEF']])

  const batchDeleteSql = querySql.buildBatchDeleteSql('docs', schema, ['org', 'doc_id', 'big_ref', 'payload'], [["O'Brien", 1, 9007199254740995n, blob]], ['1'])
  await sql(batchDeleteSql)
  assert.deepEqual(await rows('SELECT COUNT(*) FROM docs'), [[0]])

  const addColSql = querySql.buildAddColumnSql('docs', { name: 'status', type: 'TEXT', notnull: true, dfltValue: 'active' })
  await sql(addColSql)
  const renameSql = querySql.buildRenameTableSql('docs', 'docs_v2')
  await sql(renameSql)
  assert.ok((await success({ type: 'refreshSchema' })).schema.tables.some((t) => t.name === 'docs_v2'))
})
