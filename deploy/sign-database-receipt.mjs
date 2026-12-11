import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function signReceipt(payload, privateKeyPem) {
  const record = JSON.parse(payload);
  if (record.status !== 'passed' || !record.binding?.release) throw new Error('A completed operator record is required.');
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Use the approved Ed25519 signing key.');
  const bytes = Buffer.from(payload);
  return 'D2 migration evidence\n' + JSON.stringify({
    payload: bytes.toString('base64'), signature: sign(null, bytes, key).toString('base64'),
  }) + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [payloadFile, keyFile, outputFile] = process.argv.slice(2);
    if (!payloadFile || !keyFile || !outputFile) throw new Error();
    const receipt = signReceipt(readFileSync(payloadFile, 'utf8').replace(/^\uFEFF/, ''), readFileSync(keyFile));
    writeFileSync(outputFile, receipt, {flag:'wx', mode:0o600});
    console.log('Signed receipt saved. Review it before posting.');
  } catch {
    console.error('Receipt signing failed. Check the input files and use a new output path.');
    process.exitCode = 1;
  }
}
