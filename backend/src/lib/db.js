/**
 * Postgres pool + thin Supabase-like query builder for RDS cutover.
 */
import pg from 'pg';

const { Pool } = pg;

// Keep Postgres DATE (OID 1082) as raw 'YYYY-MM-DD' strings (matching Supabase PostgREST),
// avoiding UTC midnight shifts like '2026-12-16T18:30:00.000Z' in IST.
pg.types.setTypeParser(1082, (val) => val);

let pool;

/**
 * Newer node-pg treats sslmode=require as verify-full, which fails on RDS
 * (Amazon CA / intermediate chain). Prefer explicit ssl + rejectUnauthorized:false
 * when DB_SSL=true, and strip sslmode from the URL so it cannot override.
 */
function poolConnectionConfig() {
  let connectionString =
    process.env.DATABASE_URL || 'postgres://snackify:snackify@127.0.0.1:5432/snackify';
  const wantSsl =
    process.env.DB_SSL === 'true' ||
    /[?&]sslmode=/i.test(connectionString) ||
    /[?&]ssl=true\b/i.test(connectionString);

  if (wantSsl) {
    connectionString = connectionString
      .replace(/[?&]sslmode=[^&]*/gi, '')
      .replace(/[?&]ssl=true\b/gi, '')
      .replace(/[?&]uselibpqcompat=[^&]*/gi, '')
      .replace(/\?&+/g, '?')
      .replace(/[?&]$/g, '');
  }

  return {
    connectionString,
    ssl: wantSsl ? { rejectUnauthorized: false } : undefined,
  };
}

export function getPool() {
  if (pool) return pool;
  if (!process.env.DATABASE_URL) {
    console.warn(
      '[db] DATABASE_URL missing — set postgres://… for RDS/local. API DB calls will fail.'
    );
  }
  const { connectionString, ssl } = poolConnectionConfig();
  pool = new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl,
  });
  pool.on('error', (err) => {
    console.error('[db] unexpected pool error', err.message);
  });
  return pool;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

/**
 * Known json/jsonb columns & RPC args (seed for tests/cold start; augmented by
 * lazy Postgres introspection so node-pg never formats JS arrays as `{...}`).
 */
const JSON_COLUMNS = new Set([
  'app_users.app_metadata',
  'app_users.user_metadata',
  'audit_logs.new_value',
  'audit_logs.old_value',
  'bill_items.ai_suggestion',
  'cafeteria_items.dependencies',
  'employee_cafeteria_preferences.item_prefs',
  'employee_daily_learning_logs.new_profile_snapshot',
  'employee_daily_learning_logs.old_profile_snapshot',
  'employee_daily_learning_logs.score_changes',
  'manual_purchases.ai_extracted_json',
  'meal_booking_duplicate_cleanup_audit.removed_booking',
  'meal_reviews.item_ratings',
  'receipt_design.config',
  'stock_takes.ai_counts',
  'stock_takes.diff',
  'token_usage.lines',
  'vendor_events.clearance_evidence',
  'vendor_financial_documents.services',
  'vendor_operations.attendance_scope',
  'vendor_operations.auth_input',
  'vendor_operations.email_recipients',
  'vendor_operations.email_snapshot',
  'vendor_operations.request_input',
  'vendor_operations.request_output',
  'vendor_service_revisions.booking_roster',
  'vendor_service_revisions.lines',
  'vendor_services.lines',
  'vendor_services.timing',
]);

const JSON_RPC_ARGS = new Set([
  'snackify_admin_skip_meal.p_expected',
  'snackify_spend.p_lines',
]);

/**
 * Known single-column FKs: "childTable->parentTable" => fkColumn.
 * Seeded from RDS pg_constraint and augmented by lazy Postgres introspection
 * so PostgREST embeds like bill_uploads -> bill_items(*) resolve bill_id.
 */
const FK_RELATIONS = new Map([
  ['bill_items->bill_uploads', 'bill_id'],
  ['bill_items->product_conversion_master', 'conversion_master_id'],
  ['bill_stock_applications->bill_uploads', 'bill_id'],
  ['bill_stock_applications->bill_items', 'bill_item_id'],
  ['bill_stock_applications->product_conversion_master', 'conversion_master_id'],
  ['bill_uploads->profiles', 'uploaded_by_user_id'],
  ['cafeteria_recipe_ingredients->cafeteria_items', 'cafeteria_item_id'],
  ['cafeteria_recipe_ingredients->product_conversion_master', 'master_id'],
  ['inventory->products', 'product_id'],
  ['meal_bookings->profiles', 'user_id'],
  ['meal_checkins->meal_bookings', 'meal_booking_id'],
  ['notification_logs->requests', 'request_id'],
  ['notification_logs->profiles', 'user_id'],
  ['product_forecasts->products', 'product_id'],
  ['service_ratings->requests', 'request_id'],
  ['teams_activity_logs->requests', 'request_id'],
  ['teams_activity_logs->profiles', 'user_id'],
  ['telegram_user_map->profiles', 'user_id'],
  ['token_usage->token_items', 'token_item_id'],
  ['token_usage->profiles', 'user_id'],
  ['transactions->products', 'product_id'],
]);

const TABLE_COLUMNS = new Set();
let schemaLoaded = false;
let schemaLoading = null;

async function ensureJsonSchemaLoaded() {
  if (schemaLoaded || !process.env.DATABASE_URL) return;
  if (schemaLoading) return schemaLoading;
  schemaLoading = (async () => {
    try {
      const colRes = await query(
        `SELECT table_name, column_name, data_type
         FROM information_schema.columns
         WHERE table_schema = 'public'`
      );
      for (const r of colRes.rows) {
        TABLE_COLUMNS.add(`${r.table_name}.${r.column_name}`);
        if (r.data_type === 'json' || r.data_type === 'jsonb') {
          JSON_COLUMNS.add(`${r.table_name}.${r.column_name}`);
        }
      }
      const fkRes = await query(
        `SELECT
           cl.relname AS child_table,
           att.attname AS fk_column,
           ref_cl.relname AS parent_table
         FROM pg_constraint c
         JOIN pg_class cl ON cl.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = cl.relnamespace
         JOIN pg_class ref_cl ON ref_cl.oid = c.confrelid
         JOIN pg_attribute att ON att.attrelid = c.conrelid AND att.attnum = c.conkey[1]
         WHERE n.nspname = 'public' AND c.contype = 'f' AND array_length(c.conkey, 1) = 1`
      );
      for (const r of fkRes.rows) {
        const key = `${r.child_table}->${r.parent_table}`;
        if (!FK_RELATIONS.has(key)) {
          FK_RELATIONS.set(key, r.fk_column);
        }
      }
      const rpcRes = await query(
        `SELECT p.proname, p.proargnames, COALESCE(p.proallargtypes, p.proargtypes::oid[]) AS argtypes
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proargnames IS NOT NULL`
      );
      for (const r of rpcRes.rows) {
        const names = r.proargnames || [];
        const types = r.argtypes || [];
        for (let i = 0; i < names.length; i += 1) {
          // 114 = json, 3802 = jsonb
          if (Number(types[i]) === 114 || Number(types[i]) === 3802) {
            JSON_RPC_ARGS.add(`${r.proname}.${names[i]}`);
          }
        }
      }
      schemaLoaded = true;
    } catch {
      // Fall back to static map cleanly when DB is offline / in unit tests
    } finally {
      schemaLoading = null;
    }
  })();
  return schemaLoading;
}

function serializeParamValue(val, isJsonTarget) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (isJsonTarget) {
    if (typeof val === 'string') {
      try {
        JSON.parse(val);
        return val;
      } catch {
        return JSON.stringify(val);
      }
    }
    if (val instanceof Date || Buffer.isBuffer(val)) return val;
    return JSON.stringify(val);
  }
  // Safety fallback for uncached jsonb columns holding arrays of objects
  if (
    Array.isArray(val) &&
    val.some((item) => item && typeof item === 'object' && !(item instanceof Date))
  ) {
    return JSON.stringify(val);
  }
  return val;
}

function quoteIdent(name) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`Invalid identifier: ${name}`);
  }
  return `"${name}"`;
}

function singularize(name) {
  if (name.endsWith('ies')) return `${name.slice(0, -3)}y`;
  if (name.endsWith('ses')) return name.slice(0, -2);
  if (name.endsWith('s') && name.length > 1) return name.slice(0, -1);
  return name;
}

/** Split select list on commas not inside (...). */
function splitSelectParts(select) {
  const parts = [];
  let cur = '';
  let depth = 0;
  for (const ch of String(select || '*')) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/**
 * Parse PostgREST-style select into base columns + embeds.
 * Supports: *, col, rel(cols), rel!inner(cols), rel!fk!inner(cols)
 */
function parseSelectSpec(select) {
  if (!select || select === '*') return { columnsSql: '*', embeds: [] };
  const embeds = [];
  const base = [];
  for (const part of splitSelectParts(select)) {
    const embedMatch = part.match(
      /^([a-zA-Z_][a-zA-Z0-9_]*)(?:!([a-zA-Z_][a-zA-Z0-9_]*))?(?:!(inner|left))?\((.*)\)$/i
    );
    if (embedMatch) {
      const [, name, maybeFkOrInner, maybeInner, innerCols] = embedMatch;
      let fkHint = null;
      let inner = false;
      if (maybeFkOrInner && /^(inner|left)$/i.test(maybeFkOrInner)) {
        inner = true;
      } else if (maybeFkOrInner) {
        fkHint = maybeFkOrInner;
        inner = Boolean(maybeInner && /inner/i.test(maybeInner));
      } else if (maybeInner) {
        inner = /inner/i.test(maybeInner);
      }
      embeds.push({
        name,
        fkHint,
        inner,
        columns: innerCols.trim() || '*',
      });
      continue;
    }
    base.push(part);
  }
  const columnsSql = base.length === 0 ? '*' : parseColumns(base.join(', '));
  return { columnsSql, embeds };
}

function parseColumns(select) {
  if (!select || select === '*') return '*';
  return select
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      if (c === '*') return '*';
      const asMatch = c.match(/^([a-zA-Z_][a-zA-Z0-9_]*)(\s+as\s+([a-zA-Z_][a-zA-Z0-9_]*))?$/i);
      if (asMatch) {
        const col = quoteIdent(asMatch[1]);
        return asMatch[3] ? `${col} AS ${quoteIdent(asMatch[3])}` : col;
      }
      // Allow simple expressions already validated by parseSelectSpec base path
      if (/^[a-zA-Z0-9_().\s*]+$/.test(c) && !c.includes('(')) {
        return quoteIdent(c.trim());
      }
      if (/^[a-zA-Z0-9_(),.\s*]+$/.test(c)) return c;
      throw new Error(`Unsupported select column: ${c}`);
    })
    .join(', ');
}

function ensureEmbedKeyInSelect(colsSql, keyCol) {
  if (colsSql === '*') return '*';
  const quotedKey = quoteIdent(keyCol);
  const parts = colsSql.split(',').map((s) => s.trim());
  if (parts.some((p) => p === quotedKey || p.startsWith(`${quotedKey} `))) {
    return colsSql;
  }
  return `${colsSql}, ${quotedKey}`;
}

/**
 * Hydrate PostgREST-style embeds with follow-up queries.
 * many: child rows where child.{parent}_id = parent.id
 * one:  parent.{rel}_id = rel.id (or fkHint)
 */
async function hydrateEmbeds(parentTable, rows, embeds) {
  if (!embeds?.length || !rows?.length) return rows;
  await ensureJsonSchemaLoaded();
  const out = rows.map((r) => ({ ...r }));

  for (const emb of embeds) {
    const guessedLocalFk = `${singularize(emb.name)}_id`;
    const knownLocalFk = FK_RELATIONS.get(`${parentTable}->${emb.name}`);
    const localFk =
      emb.fkHint ||
      (out.some((r) => Object.prototype.hasOwnProperty.call(r, guessedLocalFk))
        ? guessedLocalFk
        : knownLocalFk || guessedLocalFk);
    const looksLikeManyToOne = out.some((r) => Object.prototype.hasOwnProperty.call(r, localFk));

    if (looksLikeManyToOne) {
      const ids = [...new Set(out.map((r) => r[localFk]).filter((v) => v != null))];
      let byId = new Map();
      if (ids.length) {
        const cols = ensureEmbedKeyInSelect(parseColumns(emb.columns), 'id');
        try {
          const result = await query(
            `SELECT ${cols} FROM ${quoteIdent(emb.name)} WHERE ${quoteIdent('id')} = ANY($1)`,
            [ids]
          );
          byId = new Map(result.rows.map((row) => [String(row.id), row]));
        } catch (err) {
          throw new Error(`embed ${emb.name}: ${err.message}`);
        }
      }
      for (const row of out) {
        const rel = byId.get(String(row[localFk])) || null;
        if (emb.inner && !rel) row.__drop = true;
        row[emb.name] = rel;
      }
      continue;
    }

    // one-to-many: child.{fk} → parent.id (prefer real pg_constraint FK, fallback to singularize)
    const childFk =
      emb.fkHint ||
      FK_RELATIONS.get(`${emb.name}->${parentTable}`) ||
      `${singularize(parentTable)}_id`;
    const parentIds = [...new Set(out.map((r) => r.id).filter((v) => v != null))];
    const cols = ensureEmbedKeyInSelect(
      parseColumns(emb.columns === '*' ? '*' : emb.columns),
      childFk
    );
    let related = [];
    if (parentIds.length) {
      const result = await query(
        `SELECT ${cols} FROM ${quoteIdent(emb.name)} WHERE ${quoteIdent(childFk)} = ANY($1)`,
        [parentIds]
      );
      related = result.rows;
    }
    const byParent = new Map();
    for (const child of related) {
      const key = String(child[childFk]);
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(child);
    }
    for (const row of out) {
      const kids = byParent.get(String(row.id)) || [];
      if (emb.inner && !kids.length) row.__drop = true;
      row[emb.name] = kids;
    }
  }

  return out.filter((r) => !r.__drop).map(({ __drop, ...rest }) => rest);
}

class QueryBase {
  constructor(table) {
    this.table = table;
    this.preds = [];
    this.orderClauses = [];
    this.limitN = null;
    this.offsetN = null;
    this.orExpr = null;
  }

  eq(col, val) {
    this.preds.push({ type: 'eq', col, val });
    return this;
  }
  neq(col, val) {
    this.preds.push({ type: 'neq', col, val });
    return this;
  }
  gt(col, val) {
    this.preds.push({ type: 'gt', col, val });
    return this;
  }
  gte(col, val) {
    this.preds.push({ type: 'gte', col, val });
    return this;
  }
  lt(col, val) {
    this.preds.push({ type: 'lt', col, val });
    return this;
  }
  lte(col, val) {
    this.preds.push({ type: 'lte', col, val });
    return this;
  }
  like(col, val) {
    this.preds.push({ type: 'like', col, val });
    return this;
  }
  ilike(col, val) {
    this.preds.push({ type: 'ilike', col, val });
    return this;
  }
  is(col, val) {
    this.preds.push({ type: 'is', col, val });
    return this;
  }
  in(col, values) {
    this.preds.push({ type: 'in', col, val: Array.isArray(values) ? values : [] });
    return this;
  }
  not(col, op, val) {
    this.preds.push({ type: 'not', col, op, val });
    return this;
  }
  or(expr) {
    this.orExpr = expr;
    return this;
  }
  order(col, opts = {}) {
    const dir = opts.ascending === false ? 'DESC' : 'ASC';
    const nulls = opts.nullsFirst ? ' NULLS FIRST' : opts.nullsLast ? ' NULLS LAST' : '';
    this.orderClauses.push(`${quoteIdent(col)} ${dir}${nulls}`);
    return this;
  }
  limit(n) {
    this.limitN = Number(n);
    return this;
  }
  range(from, to) {
    this.offsetN = Number(from);
    this.limitN = Number(to) - Number(from) + 1;
    return this;
  }

  _compilePreds(params) {
    const parts = [];
    for (const p of this.preds) {
      if (p.type === 'is' && p.val === null) {
        parts.push(`${quoteIdent(p.col)} IS NULL`);
        continue;
      }
      if (p.type === 'not' && p.op === 'is' && p.val === null) {
        parts.push(`${quoteIdent(p.col)} IS NOT NULL`);
        continue;
      }
      if (p.type === 'in') {
        if (!p.val.length) {
          parts.push('FALSE');
          continue;
        }
        const ph = p.val.map((v) => {
          params.push(v);
          return `$${params.length}`;
        });
        parts.push(`${quoteIdent(p.col)} IN (${ph.join(', ')})`);
        continue;
      }
      if (p.type === 'not' && p.op === 'eq') {
        params.push(p.val);
        parts.push(`${quoteIdent(p.col)} <> $${params.length}`);
        continue;
      }
      const opMap = {
        eq: '=',
        neq: '<>',
        gt: '>',
        gte: '>=',
        lt: '<',
        lte: '<=',
        like: 'LIKE',
        ilike: 'ILIKE',
        is: 'IS',
      };
      const op = opMap[p.type];
      if (!op) throw new Error(`Unsupported pred ${p.type}`);
      params.push(p.val);
      parts.push(`${quoteIdent(p.col)} ${op} $${params.length}`);
    }

    if (this.orExpr) {
      const orParts = String(this.orExpr)
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((chunk) => {
          const m = chunk.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\.(eq|neq|is|gt|gte|lt|lte)\.(.+)$/);
          if (!m) return null;
          const [, col, op, raw] = m;
          let val = raw;
          if (raw === 'null') val = null;
          else if (raw === 'true') val = true;
          else if (raw === 'false') val = false;
          if (op === 'is' && val === null) return `${quoteIdent(col)} IS NULL`;
          const sqlOp = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }[op];
          params.push(val);
          return `${quoteIdent(col)} ${sqlOp} $${params.length}`;
        })
        .filter(Boolean);
      if (orParts.length) parts.push(`(${orParts.join(' OR ')})`);
    }

    return parts.length ? ` WHERE ${parts.join(' AND ')}` : '';
  }

  _suffix() {
    let sql = '';
    if (this.orderClauses.length) sql += ` ORDER BY ${this.orderClauses.join(', ')}`;
    if (this.limitN != null) sql += ` LIMIT ${Number(this.limitN)}`;
    if (this.offsetN != null) sql += ` OFFSET ${Number(this.offsetN)}`;
    return sql;
  }
}

class SelectQuery extends QueryBase {
  constructor(table, columns) {
    super(table);
    const parsed = parseSelectSpec(columns);
    this.columns = parsed.columnsSql;
    this.embeds = parsed.embeds;
    this._single = false;
    this._maybeSingle = false;
  }

  select(columns) {
    const parsed = parseSelectSpec(columns);
    this.columns = parsed.columnsSql;
    this.embeds = parsed.embeds;
    return this;
  }
  single() {
    this._single = true;
    this.limitN = 1;
    return this;
  }
  maybeSingle() {
    this._maybeSingle = true;
    this.limitN = 1;
    return this;
  }
  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }

  async execute() {
    await ensureJsonSchemaLoaded();
    const params = [];
    // When embedding many-to-one, ensure FK columns are selected for hydration.
    let selectSql = this.columns;
    if (this.embeds.length && selectSql !== '*') {
      const needed = new Set();
      for (const emb of this.embeds) {
        const localFk =
          emb.fkHint ||
          FK_RELATIONS.get(`${this.table}->${emb.name}`) ||
          `${singularize(emb.name)}_id`;
        needed.add(localFk);
      }
      needed.add('id');
      const existing = new Set(
        splitSelectParts(selectSql === '*' ? '*' : this.columns.replace(/"/g, ''))
          .map((c) => c.replace(/^"|"$/g, '').split(/\s+as\s+/i)[0].trim())
      );
      const extras = [...needed].filter(
        (c) =>
          c !== '*' &&
          !existing.has(c) &&
          (!schemaLoaded || TABLE_COLUMNS.has(`${this.table}.${c}`))
      );
      if (extras.length) {
        selectSql = `${selectSql}, ${extras.map(quoteIdent).join(', ')}`;
      }
    }
    const sql = `SELECT ${selectSql} FROM ${quoteIdent(this.table)}${this._compilePreds(params)}${this._suffix()}`;
    try {
      const result = await query(sql, params);
      let rows = result.rows;
      if (this.embeds.length) {
        rows = await hydrateEmbeds(this.table, rows, this.embeds);
      }
      if (this._single) {
        if (!rows.length) {
          return {
            data: null,
            error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
          };
        }
        return { data: rows[0], error: null };
      }
      if (this._maybeSingle) return { data: rows[0] || null, error: null };
      return { data: rows, error: null, count: rows.length };
    } catch (err) {
      return { data: null, error: { message: err.message, code: err.code } };
    }
  }
}

class MutationQuery extends QueryBase {
  constructor(table, type, payload, options = {}) {
    super(table);
    this.type = type;
    this.payload = payload;
    this.options = options;
    this.returning = '*';
    this._single = false;
    this._maybeSingle = false;
  }

  select(columns = '*') {
    this.returning = columns;
    return this;
  }
  single() {
    this._single = true;
    return this;
  }
  maybeSingle() {
    this._maybeSingle = true;
    return this;
  }
  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }

  async execute() {
    try {
      await ensureJsonSchemaLoaded();
      const params = [];
      let sql = '';

      if (this.type === 'insert' || this.type === 'upsert') {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
        if (!rows.length) return { data: [], error: null };
        const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
        const colSql = keys.map(quoteIdent).join(', ');
        const valueGroups = rows.map((row) => {
          const ph = keys.map((k) => {
            params.push(serializeParamValue(row[k], JSON_COLUMNS.has(`${this.table}.${k}`)));
            return `$${params.length}`;
          });
          return `(${ph.join(', ')})`;
        });
        sql = `INSERT INTO ${quoteIdent(this.table)} (${colSql}) VALUES ${valueGroups.join(', ')}`;
        if (this.type === 'upsert') {
          const conflict = this.options.onConflict || 'id';
          const conflictCols = String(conflict)
            .split(',')
            .map((c) => quoteIdent(c.trim()))
            .join(', ');
          const updates = keys
            .filter((k) => !String(conflict).split(',').map((c) => c.trim()).includes(k))
            .map((k) => `${quoteIdent(k)} = EXCLUDED.${quoteIdent(k)}`);
          sql += ` ON CONFLICT (${conflictCols}) DO UPDATE SET ${
            updates.length ? updates.join(', ') : `${quoteIdent(keys[0])} = EXCLUDED.${quoteIdent(keys[0])}`
          }`;
        }
        sql += ` RETURNING ${parseColumns(this.returning)}`;
      } else if (this.type === 'update') {
        const keys = Object.keys(this.payload || {});
        if (!keys.length) return { data: null, error: { message: 'Empty update' } };
        const sets = keys.map((k) => {
          params.push(serializeParamValue(this.payload[k], JSON_COLUMNS.has(`${this.table}.${k}`)));
          return `${quoteIdent(k)} = $${params.length}`;
        });
        sql = `UPDATE ${quoteIdent(this.table)} SET ${sets.join(', ')}${this._compilePreds(params)}`;
        sql += ` RETURNING ${parseColumns(this.returning)}`;
      } else if (this.type === 'delete') {
        sql = `DELETE FROM ${quoteIdent(this.table)}${this._compilePreds(params)}`;
        sql += ` RETURNING ${parseColumns(this.returning)}`;
      } else {
        return { data: null, error: { message: `Unknown mutation ${this.type}` } };
      }

      const result = await query(sql, params);
      let data = result.rows;
      if (this._single || this._maybeSingle) {
        data = result.rows[0] || null;
        if (this._single && !data) {
          return { data: null, error: { message: 'No rows', code: 'PGRST116' } };
        }
      }
      return { data, error: null, count: result.rowCount };
    } catch (err) {
      return { data: null, error: { message: err.message, code: err.code } };
    }
  }
}

class FromBuilder {
  constructor(table) {
    this.table = table;
  }
  select(columns = '*') {
    return new SelectQuery(this.table, columns);
  }
  insert(payload, options = {}) {
    return new MutationQuery(this.table, 'insert', payload, options);
  }
  update(payload) {
    return new MutationQuery(this.table, 'update', payload);
  }
  upsert(payload, options = {}) {
    return new MutationQuery(this.table, 'upsert', payload, options);
  }
  delete() {
    return new MutationQuery(this.table, 'delete', null);
  }
}

export async function rpc(fnName, args = {}) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(fnName)) {
    return { data: null, error: { message: 'Invalid RPC name' } };
  }
  await ensureJsonSchemaLoaded();
  const keys = Object.keys(args);
  const params = keys.map((k) => serializeParamValue(args[k], JSON_RPC_ARGS.has(`${fnName}.${k}`)));
  const named = keys.map((k, i) => `${quoteIdent(k)} := $${i + 1}`);
  const sql =
    keys.length === 0
      ? `SELECT * FROM ${quoteIdent(fnName)}()`
      : `SELECT * FROM ${quoteIdent(fnName)}(${named.join(', ')})`;
  try {
    const result = await query(sql, params);
    if (result.fields.length === 1 && result.rows.length <= 1) {
      const val = result.rows[0]?.[result.fields[0].name];
      return { data: val ?? result.rows, error: null };
    }
    return { data: result.rows, error: null };
  } catch (err) {
    return { data: null, error: { message: err.message, code: err.code } };
  }
}

export function from(table) {
  return new FromBuilder(table);
}

/** Exported for unit tests */
export const __test = {
  parseSelectSpec,
  ensureEmbedKeyInSelect,
  singularize,
  splitSelectParts,
  serializeParamValue,
  JSON_COLUMNS,
  JSON_RPC_ARGS,
  FK_RELATIONS,
};

export const db = { from, rpc, query, getPool };
export default db;
