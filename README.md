# Cabinet Package Tool (ISM 4300)

Upload a Mozaik "Cabinet Production Package" PDF, filter the items, export to PDF or CSV.

## Run it (VS Code terminal)
```
npm install
npm run dev
```
Open http://localhost:3000 and press "Use sample (513 B)".

## Tests
```
npm run test:parser   # reads samples/513_B... and checks 65 items
npm run test:fake     # random fake data test
```

## Where things are
- `lib/parser.ts` PackageParser (regex + pdf.js)
- `lib/filter.ts` FilterEngine (recursive groupBy, generic sortBy)
- `lib/exporters.ts` Exporter (abstract) -> CsvExporter, PdfExporter
- `lib/db.ts` SQLite (6 tables) + PresetRepository
- `app/api/*` upload, items, presets, export routes
- `app/page.tsx` the screens

## Sample file
The sample production package is a real studio job, so it is not in this repo. To use the "Use sample" button and the tests, put it at `samples/513_B_Cabinet_Production_Package.pdf` and `public/sample.pdf`.
