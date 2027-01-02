// What only this extension needs. `turbowarp-extension-tools repo check` runs first and checks
// what the whole family shares.
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {promisify} from 'node:util';

interface PackageMetadata {
  name: string;
  version: string;
  homepage?: string;
  scripts?: Record<string, string>;
}

interface RepoPolicy {
  productName: string;
  packageType: string;
  homepage: string;
  extension: {
    id: string;
    standaloneBundle: string;
    manifest: string;
  };
  runtimeApi: {
    namespace: string;
  };
}

interface PackResult {
  version: string;
  files: {path: string}[];
}

const execFileAsync = promisify(execFile);
const errors: string[] = [];

const packageMetadata = JSON.parse(await readFile('package.json', 'utf8')) as PackageMetadata;
const policy = JSON.parse(await readFile('repo-policy.json', 'utf8')) as RepoPolicy;
const readme = await readFile('README.md', 'utf8');
const readmeJa = await readFile('README.ja.md', 'utf8');
const changelog = await readFile('CHANGELOG.md', 'utf8');
const config = await readFile('src/config.ts', 'utf8');
const blockDefinitions = await readFile('src/block-definitions.json', 'utf8');
const bundle = await readFile(policy.extension.standaloneBundle, 'utf8');
const manifest = JSON.parse(await readFile(policy.extension.manifest, 'utf8'));
const pages = [
  await readFile('docs/index.html', 'utf8'),
  await readFile('docs/ja/index.html', 'utf8')
];

checkPolicy();
checkPackageMetadata();
checkReadme();
checkChangelog();
checkRuntimeContracts();
await checkPackContents();

if (errors.length > 0) {
  throw new Error(`Repository policy check failed:\n- ${errors.join('\n- ')}`);
}

process.stdout.write('Repository policy is aligned.\n');

function checkPolicy() {
  if (policy.packageType !== 'capability-extension') {
    errors.push('repo-policy.json packageType must be capability-extension');
  }
  if (policy.homepage !== 'pages') {
    errors.push('repo-policy.json homepage must record Pages as the user entrypoint');
  }
  if (policy.extension?.id !== 'kubohiroyawebusbpasori') {
    errors.push('repo-policy.json must retain the WebUSB PaSoRi extension ID');
  }
  if (policy.runtimeApi?.namespace !== 'ext_kubohiroyawebusbpasori') {
    errors.push('repo-policy.json must retain the runtime API namespace');
  }
}

function checkPackageMetadata() {
  if (packageMetadata.homepage !== 'https://kubohiroya.github.io/turbowarp-webusb-pasori/') {
    errors.push('package.json homepage must point to the Pages user guide');
  }
  if (/\bnpm run\b/u.test(packageMetadata.scripts?.prepack ?? '')) {
    errors.push('package.json prepack must use pnpm commands');
  }
}

function checkReadme() {
  if (!readmeJa.includes('[English](README.md)')) {
    errors.push('README.ja.md must link to README.md');
  }
  const installLine = `pnpm add --save-exact ${packageMetadata.name}@${packageMetadata.version}`;
  const cdnUrl = `https://cdn.jsdelivr.net/npm/${packageMetadata.name}@${packageMetadata.version}/dist/webusb-pasori.js`;
  for (const text of [readme, readmeJa, ...pages]) {
    if (!text.includes('https://kubohiroya.github.io/turbowarp-webusb-pasori/')) {
      errors.push('README and Pages must link to the user guide');
    }
    if (!text.includes(installLine)) {
      errors.push('README and Pages install examples must match package version');
    }
    if (!text.includes(cdnUrl)) {
      errors.push('README and Pages CDN URLs must match package version');
    }
  }
  for (const required of ['secure context', 'WebUSB', 'user gesture', 'device permission']) {
    if (!readme.includes(required)) {
      errors.push(`README.md must describe WebUSB requirement: ${required}`);
    }
  }
  if (!readme.includes('SPDX-License-Identifier: MPL-2.0')) {
    errors.push('README.md License section must include the SPDX identifier');
  }
  if (!readmeJa.includes('SPDX-License-Identifier: MPL-2.0')) {
    errors.push('README.ja.md License section must include the SPDX identifier');
  }
}

function checkChangelog() {
  if (!changelog.includes(`## ${packageMetadata.version} `)) {
    errors.push('CHANGELOG.md must contain the current package version section');
  }
}

function checkRuntimeContracts() {
  if (!config.includes("id: 'kubohiroyawebusbpasori'")) {
    errors.push('src/config.ts must retain the WebUSB PaSoRi extension ID');
  }
  if (!bundle.includes('// License: MPL-2.0')) {
    errors.push('dist/webusb-pasori.js license metadata must be MPL-2.0');
  }
  if (!bundle.includes('// ID: kubohiroyawebusbpasori')) {
    errors.push('dist/webusb-pasori.js must retain the WebUSB PaSoRi extension ID');
  }
  if (manifest.id !== 'kubohiroyawebusbpasori') {
    errors.push('dist/extension-manifest.json must retain the WebUSB PaSoRi extension ID');
  }
  for (const opcode of [
    'connectPasoriBlock',
    'waitForNfcIdmSetRuntimeVar',
    'waitForNfcIdmSetRuntimeVarAndBroadcast',
    'lastIdmReporter',
    'connectedPasoriCount'
  ]) {
    if (!blockDefinitions.includes(`"opcode": "${opcode}"`) || !bundle.includes(opcode)) {
      errors.push(`block opcode must remain available: ${opcode}`);
    }
  }
  const legacyPoseNamePattern = new RegExp(
    [['tm', 'pose'].join(''), ['TM', 'Pose'].join(''), ['TM', 'POSE'].join('')].join('|'),
    'u'
  );
  if (legacyPoseNamePattern.test([readme, readmeJa, ...pages, bundle].join('\n'))) {
    errors.push('normal docs and dist must not retain legacy pose-era naming');
  }
}

async function checkPackContents() {
  const {stdout} = await execFileAsync('npm', [
    'pack',
    '--dry-run',
    '--ignore-scripts',
    '--foreground-scripts=false',
    '--json'
  ]);
  const [pack] = JSON.parse(stdout) as PackResult[];
  if (!pack) {
    errors.push('npm pack must report a package');
    return;
  }
  const files = new Set(pack.files.map((file) => file.path));
  for (const file of [
    policy.extension.standaloneBundle,
    policy.extension.manifest
  ]) {
    if (!files.has(file)) errors.push(`npm pack must include ${file}`);
  }
  if (pack.version !== packageMetadata.version) {
    errors.push('npm pack version must match package.json version');
  }
}
