import { createHash } from 'node:crypto';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export default {
  plugins:[{
    name:'offline-shell',apply:'build',
    async writeBundle({dir},bundle) {
      const assets = [...Object.keys(bundle).filter(k=>k==='index.html'||k.startsWith('assets/')),
        'manifest.webmanifest','app-icon-192.png','app-icon-512.png'];
      const worker = join(dir,'course-worker.js');
      const source = await readFile('public/course-worker.js','utf8');
      const hash = createHash('sha256').update(source);
      for (const path of assets) hash.update(path).update(await readFile(join(dir,path)));
      const config = {assets,version:hash.digest('hex')};
      await writeFile(worker,'self.shell='+JSON.stringify(config)+';\n'+source);
    }
  }]
};
