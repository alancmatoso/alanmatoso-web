// Uso: node scripts/gerar-hash-senha.mjs "<senha>"
// Imprime o hash scrypt para colocar em COND_SENHA_HASH ou COND_ADMIN_HASH. A senha não é guardada em lugar nenhum.
import { scryptSync, randomBytes } from 'node:crypto';
const senha = process.argv[2];
if (!senha) { console.error('Uso: node scripts/gerar-hash-senha.mjs "<senha>"'); process.exit(1); }
const N = 16384;
const sal = randomBytes(16);
const h = scryptSync(senha, sal, 32, { N, r: 8, p: 1 });
console.log(`scrypt$${N}$${sal.toString('base64url')}$${h.toString('base64url')}`);
