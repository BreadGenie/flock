import { configureOwnedTurn } from './turn-config.mjs';
import { mkdirSync, existsSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const data = resolve(process.env.JETBRIDGE_DATA_DIR ?? '.dev/data');
mkdirSync(data, {recursive:true});
const secret = resolve(data, 'turn-secret');
if (!existsSync(secret)) writeFileSync(secret, randomBytes(32).toString('hex'), {mode:0o600});
chmodSync(secret, 0o600);
const cert = resolve(data,'turn-cert.pem'), key=resolve(data,'turn-key.pem');
if (!existsSync(cert) || !existsSync(key)) execFileSync(resolve(process.env.TURN_INSTALL_PREFIX ?? '.dev/turn','bin/openssl'), ['req','-config','/dev/null','-x509','-newkey','rsa:2048','-nodes','-days','30','-subj',`/CN=${process.env.PUBLIC_IP ?? '103.48.90.246'}`,'-keyout',key,'-out',cert], {stdio:'ignore'});
chmodSync(key,0o600);
const publicProfile = process.env.JETBRIDGE_PROFILE === 'public';
const local = process.env.TURN_LISTEN_IP ?? (publicProfile ? '172.16.0.2' : '127.0.0.1');
const external = process.env.PUBLIC_IP ?? '103.48.90.246';
const totalQuota = 270;
const lines = [
 `listening-ip=${local}`, `relay-ip=${local}`,
 `listening-port=${process.env.TURN_PORT ?? 3478}`,`tls-listening-port=${process.env.TURN_TLS_PORT ?? 5349}`,
 `min-port=${process.env.TURN_MIN_PORT ?? 50200}`,`max-port=${process.env.TURN_MAX_PORT ?? 50478}`,
 ...(publicProfile ? [`external-ip=${external}/${local}`] : []),
 'realm=jetbridge.local','fingerprint','use-auth-secret',`static-auth-secret=${readFileSync(secret,'utf8').trim()}`,
 `cert=${cert}`,`pkey=${key}`,'no-multicast-peers','no-tcp-relay', 
 // Per credential: three PeerConnections × three TURN URLs, plus three allocations
 // for an overlapping send ICE restart. Two ten-person calls need 180 steady
 // allocations plus 50% reserve (270 total). All three TURN protocols use UDP
 // relay ports here. The 279-port pool leaves nine ports beyond the quota.
 'user-quota=12',`total-quota=${totalQuota}`,'relay-threads=2','no-software-attribute',
 'log-file=stdout','simple-log',`pidfile=${resolve('.dev/turnserver.internal.pid')}`,
 // Allow only the SFU address in development. Public profile needs no private exception.
 `allowed-peer-ip=${publicProfile ? external : '127.0.0.1'}`,
 ...['0.0.0.0-255.255.255.255','::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'].map(r=>`denied-peer-ip=${r}`),
 ...(publicProfile ? [] : ['allow-loopback-peers']),
];
// Coturn allow rules take precedence over denies. Deny-all prevents an arbitrary Internet relay.
// Keep 64 rows of slack above quota for the supervisor's complete session listing.
configureOwnedTurn('.dev/turnserver.conf', resolve(data,'turn-cli-password'),
 process.env.TURN_CLI_PORT ?? 5766, lines, totalQuota + 64);
