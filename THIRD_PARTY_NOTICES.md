# Third-Party Notices & Dependency Licenses

VARKYRO's original source code is licensed under the **MIT License** (see [`LICENSE`](./LICENSE)).
VARKYRO makes **no claim of ownership** over any third-party libraries, SDKs, fonts, icons, or datasets referenced or installed as dependencies. Each package retains its original copyright notices and license terms.

This inventory was verified against the installed `node_modules/*/package.json` manifests for **VARKYRO v1.4.0**.

## Direct Runtime Dependencies

| Package | Version Range | License |
| --- | --- | --- |
| `@google/genai` *(unused by email core; retained from base template)* | `^2.4.0` | Apache-2.0 |
| `@supabase/supabase-js` | `^2.120.1` | MIT |
| `@tailwindcss/vite` | `^4.3.3` | MIT |
| `@vitejs/plugin-react` | `^6.1.1` | MIT |
| `d3-geo` | `^3.1.2` | ISC |
| `dompurify` | `^3.5.1` | `(MPL-2.0 OR Apache-2.0)` *(used under Apache-2.0)* |
| `dotenv` | `^17.2.3` | BSD-2-Clause |
| `drizzle-kit` | `^0.31.11` | MIT |
| `drizzle-orm` | `^0.45.4` | Apache-2.0 |
| `express` | `^4.21.2` | MIT |
| `firebase` | `^13.5.1` | Apache-2.0 |
| `firebase-admin` | `^14.7.0` | Apache-2.0 |
| `lucide-react` | `^0.546.0` | ISC |
| `nodemailer` | `^10.6.7` | MIT-0 |
| `pg` | `^8.23.1` | MIT |
| `react` | `^19.0.1` | MIT |
| `react-dom` | `^19.0.1` | MIT |
| `recharts` | `^3.11.3` | MIT |
| `three` | `^0.187.0` | MIT |
| `topojson-client` | `^3.1.0` | ISC |
| `tsx` | `^4.21.0` | MIT |
| `vite` | `^8.3.0` | MIT |
| `world-atlas` *(Natural Earth 110m country geometry)* | `^2.0.2` | ISC |
| `zod` | `^4.6.7` | MIT |

TypeScript declaration packages (`@types/d3-geo`, `@types/dompurify`, `@types/express`, `@types/node`, `@types/nodemailer`, `@types/pg`, `@types/react`, `@types/react-dom`, `@types/three`, `@types/topojson-client`) are all licensed under **MIT**.

## Direct Development Dependencies

| Package | Version Range | License |
| --- | --- | --- |
| `autoprefixer` | `^10.4.21` | MIT |
| `esbuild` | `^0.25.0` | MIT |
| `tailwindcss` | `^4.3.3` | MIT |
| `typescript` | `^7.0.2` | Apache-2.0 |

## Notable Transitive Dependencies (Weak Copyleft / File-Level)

| Package | License | Compatibility Note |
| --- | --- | --- |
| `lightningcss` (and platform binary `lightningcss-linux-x64-gnu`) | `MPL-2.0` | Build-time CSS parser/minifier used transitively by Tailwind CSS v4. VARKYRO does not modify `lightningcss` source files; MPL-2.0 is file-level copyleft and compatible with MIT-licensed applications. |
| `dompurify` | `(MPL-2.0 OR Apache-2.0)` | Dual-licensed; selected under Apache-2.0. |

No GPL, AGPL, LGPL, or SSPL packages were found among installed dependencies (depth ≤ 3).

## External Fonts & Trademarks

- **Web Fonts**: `Plus Jakarta Sans`, `DM Sans`, and `JetBrains Mono` are loaded from Google Fonts under the SIL Open Font License 1.1.
- **Third-Party Names**: Company and service names shown in VARKYRO's integration directory (e.g., Google, Microsoft, GitHub, Amazon, Resend, Supabase, Firebase, Razorpay, Paddle, Railway, Render) are trademarks of their respective owners. Integration cards describe technical compatibility and readiness only and do **not** imply official endorsement or partnership.
