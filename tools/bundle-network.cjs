// Rebuild the optional browser bundle from peerjs@1.5.5, qrcode@1.5.4 and esbuild@0.25.12.
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const vendor = path.join(root, 'src/vendor');
fs.mkdirSync(vendor, {recursive:true});
const result = esbuild.buildSync({
  absWorkingDir:root,
  stdin: {contents: "export {Peer} from 'peerjs'; export {toCanvas} from 'qrcode';", resolveDir:root},
  bundle:true, platform:'browser', format:'iife', globalName:'LabyrinthTransport',
  nodePaths:require.resolve.paths('peerjs'), minify:true, legalComments:'inline', metafile:true,
  outfile:path.join(vendor, 'network.min.js')
});
const licenses = new Map();
// PeerJS also inlines eventemitter3 into its distributed module.
const inputs = [...Object.keys(result.metafile.inputs), require.resolve('eventemitter3', {
  paths:[path.dirname(require.resolve('peerjs'))]
})];
for (const name of inputs) {
  if (name === '<stdin>') continue;
  let dir = path.dirname(path.resolve(root,name));
  while (dir !== path.dirname(dir)) {
    const file = fs.readdirSync(dir).find(n => /^licen[cs]e(\.\w+)?$/i.test(n));
    if (file && fs.existsSync(path.join(dir, 'package.json'))) {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json')));
      licenses.set(pkg.name, pkg.name + ' ' + pkg.version + '\n' + fs.readFileSync(path.join(dir, file), 'utf8'));
      break;
    }
    dir = path.dirname(dir);
  }
}
fs.writeFileSync(path.join(vendor, 'LICENSES.txt'), [...licenses.values()].sort().join('\n\n'));
