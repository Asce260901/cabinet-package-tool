import fs from 'fs';
import { PackageParser } from '../lib/parser';
(async () => {
  const pkg = await new PackageParser().parse(new Uint8Array(fs.readFileSync('samples/513_B_Cabinet_Production_Package.pdf')));
  const count = (room: string, kind: string) => pkg.items.filter((i) => i.room === room && i.kind === kind).length;
  console.log('Job:', pkg.job, '| Date:', pkg.exportDate, '| Rooms:', pkg.rooms.join(', '));
  console.log('Items:', pkg.items.length, '| Skipped:', pkg.skipped.length);
  console.log('Pantry C/N:', count('Pantry', 'C'), count('Pantry', 'N'), '| Kitchen C/N:', count('Kitchen', 'C'), count('Kitchen', 'N'));
  const ok = pkg.items.length === 65 && pkg.skipped.length === 0 && count('Pantry', 'C') === 6 && count('Pantry', 'N') === 11 && count('Kitchen', 'C') === 27 && count('Kitchen', 'N') === 21;
  console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
})();
