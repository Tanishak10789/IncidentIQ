// A tiny in-memory stand-in for a MongoDB collection.
// It supports only the operations IncidentIQ uses, so the app can run
// without MongoDB for quick local demos. Data disappears on restart.

const clone = (o) => (o === undefined ? o : structuredClone(o));

function getPath(doc, path) {
  return path.split(".").reduce((acc, k) => (acc == null ? undefined : acc[k]), doc);
}

function matchValue(value, cond) {
  if (cond instanceof RegExp) return typeof value === "string" && cond.test(value);
  if (cond && typeof cond === "object" && !Array.isArray(cond)) {
    if ("$regex" in cond) {
      const re = new RegExp(cond.$regex, cond.$options || "");
      return typeof value === "string" && re.test(value);
    }
    if ("$in" in cond) return cond.$in.includes(value);
    if ("$ne" in cond) return value !== cond.$ne;
    if ("$exists" in cond) return (value !== undefined) === cond.$exists;
  }
  return value === cond;
}

export function matches(doc, filter = {}) {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === "$or") return cond.some((f) => matches(doc, f));
    if (key === "$and") return cond.every((f) => matches(doc, f));
    return matchValue(getPath(doc, key), cond);
  });
}

function applyUpdate(doc, update) {
  for (const [k, v] of Object.entries(update.$set || {})) {
    const parts = k.split(".");
    let target = doc;
    while (parts.length > 1) {
      const p = parts.shift();
      target[p] = target[p] ?? {};
      target = target[p];
    }
    target[parts[0]] = clone(v);
  }
  for (const [k, v] of Object.entries(update.$push || {})) {
    doc[k] = [...(doc[k] || []), clone(v)];
  }
  return doc;
}

class Cursor {
  constructor(docs) {
    this.docs = docs;
  }
  sort(spec) {
    const [[field, dir]] = Object.entries(spec);
    this.docs.sort((a, b) => {
      const x = getPath(a, field);
      const y = getPath(b, field);
      return (x > y ? 1 : x < y ? -1 : 0) * dir;
    });
    return this;
  }
  skip(n) {
    this.docs = this.docs.slice(n);
    return this;
  }
  limit(n) {
    if (n) this.docs = this.docs.slice(0, n);
    return this;
  }
  project() {
    return this;
  }
  async toArray() {
    return this.docs.map(clone);
  }
}

export class MemoryCollection {
  constructor() {
    this.docs = new Map();
  }
  async insertOne(doc) {
    this.docs.set(doc._id, clone(doc));
    return { insertedId: doc._id };
  }
  async insertMany(docs) {
    for (const d of docs) await this.insertOne(d);
    return { insertedCount: docs.length };
  }
  async findOne(filter) {
    for (const d of this.docs.values()) if (matches(d, filter)) return clone(d);
    return null;
  }
  find(filter = {}) {
    return new Cursor([...this.docs.values()].filter((d) => matches(d, filter)));
  }
  async updateOne(filter, update) {
    for (const d of this.docs.values()) {
      if (matches(d, filter)) {
        applyUpdate(d, update);
        return { matchedCount: 1, modifiedCount: 1 };
      }
    }
    return { matchedCount: 0, modifiedCount: 0 };
  }
  async findOneAndUpdate(filter, update) {
    for (const d of this.docs.values()) {
      if (matches(d, filter)) {
        applyUpdate(d, update);
        return clone(d);
      }
    }
    return null;
  }
  async deleteOne(filter) {
    for (const [id, d] of this.docs) {
      if (matches(d, filter)) {
        this.docs.delete(id);
        return { deletedCount: 1 };
      }
    }
    return { deletedCount: 0 };
  }
  async deleteMany(filter) {
    let n = 0;
    for (const [id, d] of [...this.docs]) {
      if (matches(d, filter)) {
        this.docs.delete(id);
        n++;
      }
    }
    return { deletedCount: n };
  }
  async countDocuments(filter = {}) {
    return [...this.docs.values()].filter((d) => matches(d, filter)).length;
  }
  async createIndex() {
    return "ok";
  }
}
