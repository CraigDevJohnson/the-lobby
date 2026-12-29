#!/usr/bin/env node
"use strict";

// A stand-in for the one DynamoDB table the site keeps its Members, Sign-in
// sessions, calendars, wish lists and a Foundry group's recap in
// (internal/store/dynamo.go and recap.go). It holds the table in memory and answers the DynamoDB calls the site makes, so a
// local instance and the `site member` Owner command share one store: the
// command writes the Owner's record, and the running instance reads it.
//
// The site is not changed. It is given a table name (SESSIONS_TABLE) and the
// AWS SDK's own setting for where DynamoDB is (AWS_ENDPOINT_URL_DYNAMODB),
// and talks to this process as it talks to DynamoDB.
//
// It answers only what the site's role may do (infra/modules/site/lambda.tf)
// and only the expressions internal/store writes today:
//
//   GetItem, PutItem, UpdateItem, DeleteItem, Scan
//   TransactWriteItems made of Put, Update and Delete (no ConditionCheck:
//   the site's role cannot perform one, ADR 0011)
//
//   conditions: attribute_exists(a), attribute_not_exists(a),
//               attribute_type(a, :type), contains(a, :v) on a list or a set
//               of strings, a = :v, joined with AND, OR, NOT and brackets
//   updates:    SET a = :v, REMOVE a, ADD a :number
//   answers:    ReturnValues ALL_NEW on an UpdateItem, and nothing otherwise;
//               ReturnValuesOnConditionCheckFailure ALL_OLD on an UpdateItem,
//               whose refusal then carries the item, when there is one
//
// A parameter the store never sends, such as Limit or IndexName, is refused.
//
// A Scan answers in the order of the keys' SHA-1 digests, which is stable and
// unrelated to the keys, as a hash table's is. Code that relies on Members
// coming back sorted, or in the order they were added, shows it here. It
// answers two items a page, so code that reads only the first page shows it
// too: the deployed table is read a page at a time.
//
// A GetItem or a Scan that does not ask for a ConsistentRead is answered, the
// first time after each write to an item, with the item as it was before that
// write. DynamoDB may do that for a moment after any write. Code that needs a
// strong read and does not ask for one shows it here.
//
// It keeps a Member record, and an address in another record's key, email,
// owner, members, writer or publisher, only for an address that ends in .test,
// so a real person's address cannot become a Member's in a run. What counts is
// the record a write would leave, however it is written.
//
// Anything else is refused with a ValidationException that says the stand-in
// does not implement it, and logged. That is on purpose: a change to the
// store that uses something new fails here loudly, instead of passing
// against behaviour this file guessed. Like DynamoDB, it also refuses a
// placeholder that is given and never used, or used and never given, an empty
// map of placeholders, a key over 2048 bytes, an item over 400 KB, a number
// that is not one and an empty set.
//
// What this is not: DynamoDB. A proof made against it shows what the site
// does with the answers a table gives. It does not show that DynamoDB gives
// those answers.
//
// It needs Node 22 or later and no packages.
//
//   node table-stand-in.js --table NAME --port-file FILE [--listen PORT]

const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { parseArgs } = require("node:util");
const { serve, log } = require("./lib/local");

const { values: options } = parseArgs({
  options: { table: { type: "string" }, "port-file": { type: "string" }, listen: { type: "string" } },
  strict: true,
});
if (!options.table || !options["port-file"]) {
  console.error("table-stand-in: --table and --port-file are required");
  process.exit(2);
}

const TABLE = options.table;
const KEY = "id"; // the table's hash key, a string (infra/modules/site/dynamodb.tf)
const PAGE = 2; // items a Scan reads before it answers with a LastEvaluatedKey
const MAX_KEY = 2048; // bytes in a key
const MAX_ITEM = 400 << 10; // bytes in an item, its attributes' names included
// Attribute names DynamoDB does not reserve, so an expression may use them
// bare. Anything else needs a #placeholder here, which is always safe there.
const BARE = new Set(["kind"]);

// Every parameter the store sends with each operation. Anything else is refused.
const WRITE = ["TableName", "ConditionExpression", "ExpressionAttributeNames", "ExpressionAttributeValues"];
const PARAMETERS = {
  GetItem: ["TableName", "Key", "ConsistentRead"],
  PutItem: [...WRITE, "Item"],
  UpdateItem: [...WRITE, "Key", "UpdateExpression", "ReturnValues", "ReturnValuesOnConditionCheckFailure"],
  DeleteItem: [...WRITE, "Key"],
  Scan: ["TableName", "ConsistentRead", "FilterExpression", "ExpressionAttributeNames", "ExpressionAttributeValues", "ExclusiveStartKey"],
  TransactWriteItems: ["TransactItems", "ClientRequestToken"],
  Put: [...WRITE, "Item"],
  Update: [...WRITE, "Key", "UpdateExpression"],
  Delete: [...WRITE, "Key"],
};

function known(operation, input) {
  for (const name of Object.keys(input || {})) {
    if (!PARAMETERS[operation].includes(name)) throw notImplemented(`the parameter ${name} of ${operation}`);
  }
}

const items = new Map(); // id -> item, as DynamoDB's own JSON
const before = new Map(); // id -> the item as it was before its last write, until a read that is not strong has had it

function keep(id, item) {
  before.set(id, items.get(id));
  if (item === undefined) items.delete(id);
  else items.set(id, item);
}

// The item as this read sees it.
function look(id, strong) {
  if (strong || !before.has(id)) return items.get(id);
  const was = before.get(id);
  before.delete(id);
  return was;
}

// ---- refusals ---------------------------------------------------------------

class Refusal extends Error {
  constructor(type, message, extra = {}) {
    super(message);
    this.type = type;
    this.extra = extra;
  }
}
const invalid = (message) => new Refusal("com.amazon.coral.validate#ValidationException", message);
const notImplemented = (what) =>
  invalid(`the table stand-in does not implement ${what}. Add it to table-stand-in.js, with DynamoDB's own behaviour, before the store uses it`);
// A refusal asked to carry the item carries it, when there is one.
const conditionFailed = (item) =>
  new Refusal("com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException", "The conditional request failed", item ? { Item: structuredClone(item) } : {});

// ---- attribute values -------------------------------------------------------

const TYPES = ["S", "N", "B", "BOOL", "NULL", "L", "M", "SS", "NS", "BS"];

function typeOf(value) {
  const keys = value && typeof value === "object" ? Object.keys(value) : [];
  if (keys.length !== 1 || !TYPES.includes(keys[0])) {
    throw invalid("an attribute value must have exactly one supported type");
  }
  return keys[0];
}

const bytes = (text) => Buffer.byteLength(text);

// How large DynamoDB counts a value.
function sizeOf(value) {
  const type = typeOf(value);
  const held = value[type];
  const number = (text) => Math.ceil(text.replace(/[^0-9]/g, "").length / 2) + 1;
  switch (type) {
    case "S":
      return bytes(held);
    case "N":
      return number(held);
    case "B":
      return Buffer.from(held, "base64").length;
    case "L":
      return 3 + held.reduce((sum, each) => sum + 1 + sizeOf(each), 0);
    case "M":
      return 3 + Object.entries(held).reduce((sum, [name, each]) => sum + 1 + bytes(name) + sizeOf(each), 0);
    case "SS":
      return held.reduce((sum, each) => sum + bytes(each), 0);
    case "NS":
      return held.reduce((sum, each) => sum + number(each), 0);
    case "BS":
      return held.reduce((sum, each) => sum + Buffer.from(each, "base64").length, 0);
    default:
      return 1;
  }
}

function checkNumber(text) {
  const parts = typeof text === "string" ? /^[+-]?(\d*)(?:\.(\d*))?(?:[eE][+-]?\d{1,4})?$/.exec(text) : null;
  if (!parts || !/\d/.test((parts[1] || "") + (parts[2] || ""))) throw invalid(`The parameter cannot be converted to a numeric value: ${text}`);
  if (((parts[1] || "") + (parts[2] || "")).replace(/^0+/, "").replace(/0+$/, "").length > 38) {
    throw invalid("Attempting to store more than 38 significant digits in a Number");
  }
  const size = Math.abs(Number(text));
  if (size !== 0 && (size >= 1e126 || size < 1e-130)) throw invalid("Number overflow. Attempting to store a number with magnitude larger than supported range");
}

// checkValue refuses a value DynamoDB would not take, however deep it sits.
function checkValue(value, depth = 0) {
  const type = typeOf(value);
  const held = value[type];
  if (depth > 32) throw invalid("Nesting Levels have exceeded supported limits");
  const wrong = () => invalid(`an attribute value of type ${type} holds something else`);
  switch (type) {
    case "S":
    case "B":
      if (typeof held !== "string") throw wrong();
      return;
    case "N":
      checkNumber(held);
      return;
    case "BOOL":
      if (typeof held !== "boolean") throw wrong();
      return;
    case "NULL":
      if (held !== true) throw wrong();
      return;
    case "L":
      if (!Array.isArray(held)) throw wrong();
      for (const each of held) checkValue(each, depth + 1);
      return;
    case "M":
      if (!held || typeof held !== "object") throw wrong();
      for (const each of Object.values(held)) checkValue(each, depth + 1);
      return;
    default:
      if (!Array.isArray(held) || held.some((each) => typeof each !== "string")) throw wrong();
      if (held.length === 0) throw invalid("One or more parameter values were invalid: An string set  may not be empty");
      if (new Set(held).size !== held.length) throw invalid(`One or more parameter values were invalid: Input collection [${held.join(", ")}] contains duplicates.`);
      if (type === "NS") for (const each of held) checkNumber(each);
  }
}

function sameNumber(a, b) {
  const whole = /^-?\d+$/;
  return whole.test(a) && whole.test(b) ? BigInt(a) === BigInt(b) : Number(a) === Number(b);
}

function equal(a, b) {
  const type = typeOf(a);
  if (type !== typeOf(b)) return false;
  const [x, y] = [a[type], b[type]];
  switch (type) {
    case "N":
      return sameNumber(x, y);
    case "L":
      return x.length === y.length && x.every((each, i) => equal(each, y[i]));
    case "M": {
      const names = Object.keys(x);
      return names.length === Object.keys(y).length && names.every((name) => name in y && equal(x[name], y[name]));
    }
    case "SS":
    case "BS":
      return x.length === y.length && x.every((each) => y.includes(each));
    case "NS":
      return x.length === y.length && x.every((each) => y.some((other) => sameNumber(each, other)));
    default:
      return x === y;
  }
}

function contains(held, wanted) {
  // A null is none of the types contains() looks into, so it holds nothing.
  if (!held || typeOf(held) === "NULL") return false;
  if (typeOf(held) === "SS") return typeOf(wanted) === "S" && held.SS.includes(wanted.S);
  if (typeOf(held) !== "L") throw notImplemented("contains() on anything but a list or a set of strings");
  return held.L.some((each) => equal(each, wanted));
}

function add(held, amount) {
  if (typeOf(amount) !== "N") throw notImplemented("ADD with anything but a number");
  if (!held) return { N: amount.N };
  if (typeOf(held) !== "N") throw invalid("An operand in the update expression has an incorrect data type");
  const whole = /^-?\d+$/;
  const sum = whole.test(held.N) && whole.test(amount.N) ? BigInt(held.N) + BigInt(amount.N) : Number(held.N) + Number(amount.N);
  return { N: String(sum) };
}

// ---- expressions ------------------------------------------------------------

// The placeholders one request gives, and which of them its expressions used.
class Placeholders {
  constructor(input) {
    this.names = input.ExpressionAttributeNames;
    this.values = input.ExpressionAttributeValues;
    this.usedNames = new Set();
    this.usedValues = new Set();
    for (const [what, given] of Object.entries({ ExpressionAttributeNames: this.names, ExpressionAttributeValues: this.values })) {
      if (given !== undefined && Object.keys(given || {}).length === 0) throw invalid(`${what} must not be empty`);
    }
    for (const value of Object.values(this.values || {})) checkValue(value);
  }

  name(token) {
    if (!this.names || !(token in this.names)) {
      throw invalid(`Invalid expression: An expression attribute name used in the document path is not defined; attribute name: ${token}`);
    }
    this.usedNames.add(token);
    return this.names[token];
  }

  value(token) {
    if (!this.values || !(token in this.values)) {
      throw invalid(`Invalid expression: An expression attribute value used in expression is not defined; attribute value: ${token}`);
    }
    this.usedValues.add(token);
    return this.values[token];
  }

  // DynamoDB refuses a placeholder that no expression used.
  finish() {
    const idle = (given, used) => Object.keys(given || {}).filter((each) => !used.has(each));
    const names = idle(this.names, this.usedNames);
    if (names.length) throw invalid(`Value provided in ExpressionAttributeNames unused in expressions: keys: {${names.join(", ")}}`);
    const values = idle(this.values, this.usedValues);
    if (values.length) throw invalid(`Value provided in ExpressionAttributeValues unused in expressions: keys: {${values.join(", ")}}`);
  }
}

function tokenize(text) {
  const tokens = [];
  const pattern = /\s*(?:(<>|<=|>=|[=<>(),])|(:[A-Za-z0-9_]+)|(#[A-Za-z0-9_]+)|([A-Za-z_][A-Za-z0-9_]*))/y;
  let at = 0;
  while (at < text.length) {
    if (/^\s*$/.test(text.slice(at))) break;
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (!match) throw notImplemented(`the expression syntax at "${text.slice(at, at + 20)}"`);
    at = pattern.lastIndex;
    if (match[1]) tokens.push({ kind: "symbol", text: match[1] });
    else if (match[2]) tokens.push({ kind: "value", text: match[2] });
    else if (match[3]) tokens.push({ kind: "name", text: match[3] });
    else tokens.push({ kind: "word", text: match[4] });
  }
  return tokens;
}

class Reader {
  constructor(text, placeholders) {
    this.tokens = tokenize(text);
    this.at = 0;
    this.placeholders = placeholders;
  }

  peek() {
    return this.tokens[this.at] || { kind: "end", text: "" };
  }

  next() {
    return this.tokens[this.at++] || { kind: "end", text: "" };
  }

  isWord(word) {
    const token = this.peek();
    return token.kind === "word" && token.text.toUpperCase() === word;
  }

  expect(symbol) {
    const token = this.next();
    if (token.kind !== "symbol" || token.text !== symbol) throw invalid(`Invalid expression: expected "${symbol}" near "${token.text}"`);
  }

  // An attribute's name: a #placeholder, or a bare name DynamoDB does not reserve.
  path() {
    const token = this.next();
    if (token.kind === "name") return this.placeholders.name(token.text);
    if (token.kind === "word" && BARE.has(token.text)) return token.text;
    if (token.kind === "word") {
      throw notImplemented(`the bare attribute name "${token.text}" (use a #placeholder; DynamoDB reserves many words)`);
    }
    throw invalid(`Invalid expression: expected an attribute name near "${token.text}"`);
  }

  value() {
    const token = this.next();
    if (token.kind !== "value") throw notImplemented(`an operand that is not a :value, near "${token.text}"`);
    return this.placeholders.value(token.text);
  }

  end() {
    if (this.peek().kind !== "end") throw notImplemented(`the expression syntax near "${this.peek().text}"`);
  }
}

// condition reads a ConditionExpression or FilterExpression into a function
// of the item, which is {} for no item.
function condition(text, placeholders) {
  const reader = new Reader(text, placeholders);
  const either = () => {
    let left = both();
    while (reader.isWord("OR")) {
      reader.next();
      const [a, b] = [left, both()];
      left = (item) => a(item) || b(item);
    }
    return left;
  };
  const both = () => {
    let left = one();
    while (reader.isWord("AND")) {
      reader.next();
      const [a, b] = [left, one()];
      left = (item) => a(item) && b(item);
    }
    return left;
  };
  const one = () => {
    const token = reader.peek();
    if (reader.isWord("NOT")) {
      reader.next();
      const inner = one();
      return (item) => !inner(item);
    }
    if (token.kind === "symbol" && token.text === "(") {
      reader.next();
      const inner = either();
      reader.expect(")");
      return inner;
    }
    const after = reader.tokens[reader.at + 1];
    if (token.kind === "word" && after && after.kind === "symbol" && after.text === "(") {
      reader.next();
      reader.expect("(");
      const name = reader.path();
      let test;
      if (token.text === "attribute_exists") test = (item) => name in item;
      else if (token.text === "attribute_not_exists") test = (item) => !(name in item);
      else if (token.text === "attribute_type") {
        // DynamoDB takes the type as a string placeholder naming one of its
        // types, and refuses any other.
        reader.expect(",");
        const type = reader.value();
        if (typeOf(type) !== "S" || !TYPES.includes(type.S)) {
          throw invalid(`Invalid ConditionExpression: Invalid attribute type name found; type: ${JSON.stringify(type)}, valid types: {${TYPES.join(",")}}`);
        }
        test = (item) => name in item && typeOf(item[name]) === type.S;
      }
      else if (token.text === "contains") {
        reader.expect(",");
        const wanted = reader.value();
        test = (item) => contains(item[name], wanted);
      } else throw notImplemented(`the function ${token.text}()`);
      reader.expect(")");
      return test;
    }
    const name = reader.path();
    const operator = reader.next();
    if (operator.kind !== "symbol" || operator.text !== "=") throw notImplemented(`the comparison "${operator.text}"`);
    const wanted = reader.value();
    return (item) => name in item && equal(item[name], wanted);
  };
  const test = either();
  reader.end();
  return test;
}

// update reads an UpdateExpression into the changes it makes, in order.
function update(text, placeholders) {
  const reader = new Reader(text, placeholders);
  const changes = [];
  const seen = new Set();
  const touched = new Set();
  const touch = (name) => {
    if (name === KEY) throw invalid(`One or more parameter values were invalid: Cannot update attribute ${KEY}. This attribute is part of the key`);
    if (touched.has(name)) throw invalid(`Invalid UpdateExpression: Two document paths overlap with each other; must remove or rewrite one of these paths; path one: [${name}], path two: [${name}]`);
    touched.add(name);
    return name;
  };
  while (reader.peek().kind !== "end") {
    const clause = reader.next();
    const word = clause.kind === "word" ? clause.text.toUpperCase() : "";
    if (!["SET", "REMOVE", "ADD"].includes(word)) throw notImplemented(`the update clause "${clause.text}"`);
    if (seen.has(word)) throw invalid(`Invalid UpdateExpression: The "${word}" section can only be used once in an update expression;`);
    seen.add(word);
    for (;;) {
      const name = touch(reader.path());
      if (word === "SET") {
        reader.expect("=");
        changes.push({ word, name, value: reader.value() });
      } else if (word === "ADD") {
        changes.push({ word, name, value: reader.value() });
      } else {
        changes.push({ word, name });
      }
      const more = reader.peek();
      if (more.kind !== "symbol" || more.text !== ",") break;
      reader.next();
    }
  }
  if (changes.length === 0) throw invalid("Invalid UpdateExpression: The expression can not be empty;");
  return (item) => {
    const next = structuredClone(item);
    for (const change of changes) {
      if (change.word === "SET") next[change.name] = structuredClone(change.value);
      else if (change.word === "ADD") next[change.name] = add(next[change.name], change.value);
      else delete next[change.name];
    }
    return next;
  };
}

// ---- the table --------------------------------------------------------------

function table(name) {
  if (name !== TABLE) throw new Refusal("com.amazonaws.dynamodb.v20120810#ResourceNotFoundException", "Requested resource not found");
}

function keyOf(key) {
  const names = key && typeof key === "object" ? Object.keys(key) : [];
  if (names.length !== 1 || names[0] !== KEY || typeof key[KEY].S !== "string" || key[KEY].S === "") {
    throw invalid("The provided key element does not match the schema");
  }
  if (bytes(key[KEY].S) > MAX_KEY) throw invalid(`One or more parameter values were invalid: Size of hashkey has exceeded the maximum size limit of${MAX_KEY} bytes`);
  return key[KEY].S;
}

function itemKey(item) {
  if (!item || typeof item !== "object" || !item[KEY]) throw invalid(`One or more parameter values were invalid: Missing the key ${KEY} in the item`);
  for (const value of Object.values(item)) checkValue(value);
  return keyOf({ [KEY]: item[KEY] });
}

// What a write may not leave behind: an item DynamoDB would not hold, or a
// real person's address. It looks at the record as the write would leave it,
// so it makes no difference how the write is put.
const ADDRESS = /^[^@\s\p{C}]+@[a-z0-9.-]+\.test$/u;
function mayBeKept(record) {
  if (sizeOf({ M: record }) > MAX_ITEM) throw invalid("Item size has exceeded the maximum allowed size");
  const id = record[KEY].S;
  const real = () => invalid("the table stand-in keeps a record only of an invented address, which ends in .test");
  if (/^member#/i.test(id) || (record.kind && record.kind.S === "member")) {
    const address = id.slice("member#".length);
    if (!id.startsWith("member#") || !ADDRESS.test(address) || !record.email || record.email.S !== address) throw real();
  }
  // A calendar's and a Wish list's key end in an address too.
  if (id.includes("@") && !ADDRESS.test(id.slice(id.lastIndexOf("#") + 1))) throw real();
  for (const name of ["email", "owner"]) {
    if (record[name] && typeof record[name].S === "string" && !ADDRESS.test(record[name].S)) throw real();
  }
  // A managed list's co-editors or a recap's group, each a generation and an
  // address, and the group's writer and its card's publisher, who are the same.
  for (const member of (record.members && record.members.SS) || []) {
    if (!ADDRESS.test(member.slice(member.lastIndexOf("#") + 1))) throw real();
  }
  if (record.writer && !ADDRESS.test(String(record.writer.S).replace(/^.*#/s, ""))) throw real();
  if (record.publisher && !ADDRESS.test(String(record.publisher.S).replace(/^.*#/s, ""))) throw real();
}

// One write, read into what it checks and what it does. Nothing is changed
// until commit(), so a transaction can check every action first.
function write(kind, input) {
  table(input.TableName);
  const placeholders = new Placeholders(input);
  const id = kind === "Put" ? itemKey(input.Item) : keyOf(input.Key);
  const test = input.ConditionExpression === undefined ? () => true : condition(input.ConditionExpression, placeholders);
  const change = kind === "Update" ? update(input.UpdateExpression || "", placeholders) : null;
  placeholders.finish();
  const was = items.get(id);
  return {
    id,
    was,
    holds: () => test(was || {}),
    // The record this write would leave, which must be one that may be kept.
    after: () => {
      if (kind === "Delete") return undefined;
      const record = kind === "Put" ? structuredClone(input.Item) : change(was || { [KEY]: { S: id } });
      mayBeKept(record);
      return record;
    },
  };
}

function single(kind, input) {
  const wanted = input.ReturnValues || "NONE";
  if (wanted !== "NONE" && wanted !== "ALL_NEW") {
    throw notImplemented(`ReturnValues ${wanted} on ${kind}Item`);
  }
  // Only an UpdateItem may ask for it (PARAMETERS), and DynamoDB knows no
  // other value.
  const failed = input.ReturnValuesOnConditionCheckFailure || "NONE";
  if (failed !== "NONE" && failed !== "ALL_OLD") {
    throw invalid(`ReturnValuesOnConditionCheckFailure ${failed} is not one of NONE and ALL_OLD`);
  }
  const action = write(kind, input);
  if (!action.holds()) throw conditionFailed(failed === "ALL_OLD" ? action.was : undefined);
  const after = action.after();
  keep(action.id, after);
  if (wanted === "ALL_NEW") return { Attributes: structuredClone(after) };
  return {};
}

const OPERATIONS = {
  GetItem(input) {
    table(input.TableName);
    const item = look(keyOf(input.Key), input.ConsistentRead === true);
    return item ? { Item: structuredClone(item) } : {};
  },
  PutItem: (input) => single("Put", input),
  UpdateItem: (input) => single("Update", input),
  DeleteItem: (input) => single("Delete", input),

  Scan(input) {
    table(input.TableName);
    const placeholders = new Placeholders(input);
    const wanted = input.FilterExpression === undefined ? () => true : condition(input.FilterExpression, placeholders);
    placeholders.finish();
    const strong = input.ConsistentRead === true;
    const order = (id) => crypto.createHash("sha1").update(id).digest("hex");
    const ids = [...new Set([...items.keys(), ...(strong ? [] : before.keys())])].sort((a, b) => (order(a) < order(b) ? -1 : 1));
    const from = input.ExclusiveStartKey ? ids.findIndex((id) => order(id) > order(keyOf(input.ExclusiveStartKey))) : 0;
    const limit = PAGE;
    const read = from < 0 ? [] : ids.slice(from, from + limit);
    const seen = read.map((id) => look(id, strong)).filter((item) => item !== undefined);
    const found = seen.filter((item) => wanted(item));
    const answer = { Items: structuredClone(found), Count: found.length, ScannedCount: seen.length };
    if (from >= 0 && from + limit < ids.length) answer.LastEvaluatedKey = { [KEY]: { S: read[read.length - 1] } };
    return answer;
  },

  TransactWriteItems(input) {
    const list = input.TransactItems;
    if (!Array.isArray(list) || list.length < 1 || list.length > 100) throw invalid("Member must have length less than or equal to 100, and greater than or equal to 1");
    const actions = list.map((entry) => {
      const kinds = Object.keys(entry || {});
      if (kinds.length !== 1) throw invalid("TransactItems can only contain one of Check, Put, Update or Delete");
      if (kinds[0] === "ConditionCheck") {
        // The site's role is allowed no ConditionCheckItem (ADR 0011), so
        // the deployed site would be refused here too.
        throw new Refusal("com.amazon.coral.service#AccessDeniedException", "the site's role is not authorized to perform: dynamodb:ConditionCheckItem");
      }
      if (!["Put", "Update", "Delete"].includes(kinds[0])) throw invalid("TransactItems can only contain one of Check, Put, Update or Delete");
      known(kinds[0], entry[kinds[0]]);
      return write(kinds[0], entry[kinds[0]]);
    });
    if (new Set(actions.map((action) => action.id)).size !== actions.length) {
      throw invalid("Transaction request cannot include multiple operations on one item");
    }
    const reasons = actions.map((action) => (action.holds() ? { Code: "None" } : { Code: "ConditionalCheckFailed", Message: "The conditional request failed" }));
    if (reasons.some((reason) => reason.Code !== "None")) {
      throw new Refusal(
        "com.amazonaws.dynamodb.v20120810#TransactionCanceledException",
        `Transaction cancelled, please refer cancellation reasons for specific reasons [${reasons.map((reason) => reason.Code).join(", ")}]`,
        { CancellationReasons: reasons },
      );
    }
    const records = actions.map((action) => [action.id, action.after()]);
    for (const [id, record] of records) keep(id, record);
    return {};
  },
};

// ---- HTTP -------------------------------------------------------------------

// What a log line says about a call: the kinds of record it named, never a
// whole key. A session's key is its cookie's value.
function kindsOf(input) {
  const ids = [];
  const note = (holder) => {
    const id = holder && ((holder.Key && holder.Key[KEY]) || (holder.Item && holder.Item[KEY]));
    if (id && typeof id.S === "string") ids.push(id.S.split("#")[0]);
  };
  note(input);
  for (const entry of input.TransactItems || []) for (const action of Object.values(entry || {})) note(action);
  return ids.join(",");
}

function answer(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/x-amz-json-1.0",
    "x-amzn-RequestId": crypto.randomUUID(),
    "x-amz-crc32": String(zlib.crc32(text)),
    "Content-Length": Buffer.byteLength(text),
  });
  res.end(text);
}

function handle(req, res, body) {
  const wanted = String(req.headers["x-amz-target"] || "");
  const operation = wanted.startsWith("DynamoDB_20120810.") ? wanted.slice("DynamoDB_20120810.".length) : "";
  const line = { operation: operation || wanted || `${req.method} ${req.url}` };
  try {
    if (req.method === "GET" && req.url === "/healthz") {
      line.outcome = "ok";
      res.writeHead(204);
      res.end();
      return;
    }
    if (!operation) {
      // Another AWS service's call, sent here because AWS_ENDPOINT_URL names
      // this process. It is refused here and never reaches AWS.
      throw new Refusal("com.amazon.coral.service#UnknownOperationException", "the table stand-in answers DynamoDB calls only");
    }
    if (!Object.hasOwn(OPERATIONS, operation)) throw notImplemented(`the operation ${operation}`);
    let input;
    try {
      input = JSON.parse(body || "{}");
    } catch {
      input = null;
    }
    if (!input || typeof input !== "object") throw new Refusal("com.amazon.coral.service#SerializationException", "the request's body is not a JSON object");
    line.kinds = kindsOf(input);
    known(operation, input);
    const output = OPERATIONS[operation](input);
    if (operation === "Scan") line.found = output.Count;
    line.outcome = "ok";
    answer(res, 200, output);
  } catch (error) {
    if (!(error instanceof Refusal)) {
      line.outcome = `stand-in failure: ${error.stack}`;
      answer(res, 500, { __type: "com.amazonaws.dynamodb.v20120810#InternalServerError", message: "the table stand-in failed" });
    } else {
      line.outcome = error.type.split("#")[1];
      if (/ValidationException|UnknownOperation|AccessDenied|Serialization/.test(line.outcome)) line.why = error.message;
      answer(res, 400, { __type: error.type, message: error.message, Message: error.message, ...error.extra });
    }
  } finally {
    log({ ...line, items: items.size });
  }
}

serve({ portFile: options["port-file"], listen: options.listen, note: { table: TABLE }, answer: handle });
