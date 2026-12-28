/**
 * Tiny persistent memory of projector receivers that were seen before.
 *
 * A projector's DHCP address may move, even to another subnet routed by the
 * same gateway. Its DNS name usually follows it. Remembering the last names
 * lets a fresh DSH Host resolve the projector again without sweeping unrelated
 * networks or depending on the tvkuai.com cloud.
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const MAX_KNOWN = 32

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function cleanRecord(value) {
  if (!value || typeof value !== 'object') return null
  const record = {
    name: nonEmpty(value.name),
    hostname: nonEmpty(value.hostname),
    address: nonEmpty(value.address),
  }
  if (!record.name && !record.hostname && !record.address) return null
  return record
}

/** Normalise persisted JSON or an array of records; invalid entries are dropped. */
export function normaliseKnownReceivers(value) {
  const list = Array.isArray(value) ? value : Array.isArray(value?.devices) ? value.devices : []
  const records = []
  for (const item of list) {
    const record = cleanRecord(item)
    if (record) records.push(record)
  }
  return records.slice(-MAX_KNOWN)
}

/** Default state file under the DSH home, never inside the plugin itself. */
export function knownReceiversFile(env = process.env, home = os.homedir()) {
  const dshHome = nonEmpty(env.DSH_HOME) ?? path.join(home, '.dsh')
  return path.join(dshHome, 'storages', 'dsh-tvkuai-upload', 'known-receivers.json')
}

export async function loadKnownReceivers(file) {
  try {
    return normaliseKnownReceivers(JSON.parse(await fs.readFile(file, 'utf8')))
  } catch {
    return []
  }
}

export async function saveKnownReceivers(file, devices) {
  const records = normaliseKnownReceivers(devices)
  await fs.mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  await fs.writeFile(temp, `${JSON.stringify({ version: 1, devices: records }, null, 2)}\n`, 'utf8')
  await fs.rename(temp, file)
}

function sameRecord(a, b) {
  const ah = a.hostname?.toLowerCase()
  const bh = b.hostname?.toLowerCase()
  if (ah && bh && ah === bh) return true
  if (a.address && b.address && a.address === b.address) return true
  return !ah && !bh && Boolean(a.name && b.name && a.name === b.name)
}

/** Merge newly discovered receivers into remembered records, updating a moved address. */
export function mergeKnownReceivers(previous, discovered) {
  const merged = normaliseKnownReceivers(previous).map(record => ({ ...record }))
  for (const record of normaliseKnownReceivers(discovered)) {
    const index = merged.findIndex(existing => sameRecord(existing, record))
    if (index < 0) {
      merged.push(record)
      continue
    }
    merged[index] = {
      name: record.name ?? merged[index].name,
      hostname: record.hostname ?? merged[index].hostname,
      address: record.address ?? merged[index].address,
    }
  }
  return merged.slice(-MAX_KNOWN)
}
