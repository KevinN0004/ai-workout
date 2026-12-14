# 0017. Type-check JavaScript through JSDoc, one file at a time

Accepted. Decided by the owner on 2026-11-02 for roadmap lane D1. The design is
`docs/specs/2026-11-02-jsdoc-type-checking-design.md`.

## Decision

Files stay `.js` and `.jsx`, and their types live in JSDoc comments. TypeScript 7 checks a
file once `// @ts-check` is on its own line below its header, with `strict` on and `checkJs`
off, so files opt in one at a time. `npm run typecheck` runs in CI. Roadmap milestone M4
turned `checkJs` on for every file and retired the pragmas on 2026-11-26 (#457).

## Options

- **JSDoc and `// @ts-check`**, chosen. Nothing changes in the build, the runtime, the
  imports or the ESLint setup, and any file can still become `.ts` later.
- **`.ts` and `.tsx` files**, with Node's built-in type stripping on the server. Every server
  import would have to name its `.ts` file, only erasable syntax would be allowed, so no
  enums, and ESLint, knip and the header test would each need TypeScript settings.
- **Holding D1** for later.

## What TypeScript 7 does here

Probed on 7.0.2, the release current on 2026-11-02, in a scratch project:

- **It still checks JSDoc in JavaScript.** It dropped Closure-era patterns: `@enum`, `@class`
  and `@constructor`, constructor functions, `function(string)` type syntax, and values used
  as types without `typeof`. None appears in `client/src` or `server/src`.
- **`strict` defaults to true and `types` to `[]`.** Both tsconfigs write them out anyway, so
  a reader does not need to know the defaults.
- **The pragma's position decides whether a file is checked, and a wrong position fails
  silently.** It is honoured directly below a block or line header, and after a blank line.
  It is ignored below the first import, and inside the header's own `/** */` block. This is
  why `repo-invariants.test.mjs` checks where each pragma sits, not only how many there are.
- **Strict checking sees the null-as-zero class only through types.** It flags a
  `number | null` passed where a `number` is expected, so a typed `toNumberOrNull` makes its
  callers handle the absent case. It does not flag `Number(null)`, because `Number` accepts
  any value. So the numeric-coercion contract tests stay
  ([0001](0001-absent-is-not-zero.md)).

## Guards

`scripts/__tests__/repo-invariants.test.mjs`, "type-checked files", since M4:

- each of the four configs (`tsconfig.json` and `tsconfig.test.json` in each workspace) has
  `strict` and `checkJs` on, and each source config keeps the tests out of its program;
- no file under either `src` carries a `@ts-check` or `@ts-nocheck` pragma;
- each test config is its source config with no option of its own, and each workspace's
  `typecheck` runs both programs;
- CI runs `npm run typecheck`, after `prisma generate`.

Until M4, a pragma-position test, `TYPE_CHECKED_FILES` and a sweep per area (the client's
data layer, the server, the pages, each workspace's tests) did this one file at a time. Each
guard was mutation-tested when it landed, along with a type error in each checked file. All
were caught.

## The readability SOP

`docs/code-readability-sop.md`, rule 2, banned JSDoc types because nothing checked them. In
a checked file `npm run typecheck` checks every one, so they cannot drift. There, each
parameter the checker cannot infer gets a `@param {Type}` line below the prose summary. A
`@returns {Type}` is added only where the inferred return is wider than the truth. Since M4
every file is checked, so the ban is gone.

## Types shared across the workspaces (phase 2)

Decided 2026-11-14, `docs/specs/2026-11-14-api-body-types-design.md`. Each request body the
client sends is built by a function in `client/src/lib/requestBodies.js` (and the profile by
`personalToProfile`), whose `@returns` names a typedef beside the server's zod schema, so a
misspelled or mistyped field fails `npm run typecheck`.

- **Client source names server code only inside a JSDoc `import()` type.** That is a comment
  to Vite, so nothing reaches the bundle. Runtime imports of server code stay in test files.
- **`DeclaredBody<S>` is a schema's declared fields,** `z.input` of a `ZodObject` built from
  its `shape`. Plain `z.input` of a `.passthrough()` schema carries an index signature, and a
  misspelled key passes. A field zod coerces (numbers, booleans) reads as `unknown`, so only
  its name and whether it is required are checked. Keys arriving by spread are not checked
  for extras, so signup's nested profile still carries undeclared keys.
- **It rests on two conditions.** `zod` resolves from the root `node_modules`, because npm
  hoists it; a server-only install would break the client's typecheck. And once a client file
  names a checked server file, the client's program checks that file too, under the client's
  options, so it must pass both.

`repo-invariants.test.mjs` holds it: every exported `…BodySchema` in the two schema files has
a `DeclaredBody` typedef, and every such typedef is named by a checked client file.

## The client's data layer (phase 3)

Decided 2026-11-16, `docs/specs/2026-11-16-client-data-layer-types-design.md`. Every source
file in `client/src/lib/` and `client/src/app/` (its `hooks/` and `components/` included),
`client/src/hooks/`, `client/src/components/`, `App.jsx` and `main.jsx` is checked: 37 files
over five PRs, each proved annotation only by a build byte-identical to `main`'s.

- **The guard.** "every source file in the client's data layer is checked", in
  `repo-invariants.test.mjs`, fails on a source file there without the pragma, so a new one
  is checked from its first commit. It also fails if its sweep finds fewer than 43 files, so a
  moved folder cannot leave it checking nothing.
- **The server's answers stay `any`** until the server's read side is checked: each
  `res.json()` and the signed-in user. Where one is passed around whole it has a name,
  `Dashboard` in `lib/dashboard.js`, so typing it later changes one typedef.
- **Props.** A component with up to three props types them inline in its `@param`; one with
  more gets a `<Name>Props` typedef.
- **State or a ref that starts empty** is typed at its initial value,
  `useState(/** @type {Toast | null} */ (null))`, which declares it and needs no comment. An
  update callback on state typed `any` gets its parameter typed inline, since the setter gives
  it no type.
- **A caught error** can be typed only `any` or `unknown` (TS1196). Read once, it is cast in
  place, `/** @type {Error} */ (err).message`. Read more than once, the catch types the
  variable, `catch (/** @type {any} */ err)`, with a comment naming what throws (the owner's
  choice, 2026-11-16). Neither adds a variable to hold the cast: a new statement changes the
  bundle and the coverage figures.
- **The tooling's types.** The client tsconfig's `types` names `vite/client` and
  `vite-plugin-pwa/react`, for CSS and asset imports, `import.meta.env` and the PWA plugin's
  virtual module; the server's names `node`. `@types/react` and `@types/react-dom` are client
  dev dependencies, because React's types reached the client only through Testing Library and
  React DOM's not at all. Vite types an `import.meta.env` key it does not declare as `any`, so
  a parameter defaulted from one accepts anything.

## The server's source (phase 4)

Decided 2026-11-17, `docs/specs/2026-11-17-server-source-types-design.md`. Every source
file in `server/src` is checked: 53 files over six PRs (#426 to #431), each proved annotation
only by syntax trees identical to `main`'s and the same coverage figures. #428 fixed the
one defect the types showed.

- **The guard.** "every source file in the server is checked", in `repo-invariants.test.mjs`,
  fails on a tracked server source file without the pragma, so a new one is checked from its
  first commit. It also fails if its sweep finds fewer than 75 files.
- **One declaration file, `server/src/types/express.d.ts`,** adds the app's own fields to
  Express's `Request`: `requestId`, `log`, `user` and `csrfToken`. JSDoc cannot do this,
  because only a `.d.ts` can merge into a global namespace's interface. Nothing imports or runs
  it, the header test covers `.ts`, and server coverage excludes `**/*.d.ts`. `user` stays
  `AuthUser | null` and optional; a read behind `requireAuth` casts it in place, one comment
  per file (the owner's choice, 2026-11-19).
- **The tooling's types.** `@types/express`, `@types/cors` and `@types/pg` are server dev
  dependencies; `pg`'s types had come only through `@prisma/adapter-pg`. The client
  tsconfig's `types` also names `node`, because the client program checks the server files a
  client JSDoc type reaches, and one of them imports `crypto` (the owner's choice).
- **Prisma is typed as `PrismaClient`,** with each row from Prisma's model or
  `<Model>GetPayload` types, and a transaction as `Prisma.TransactionClient`. CI's quality
  job runs `prisma generate` before Typecheck, since only it writes those types, and a
  repo-invariant test holds the step there. A misspelled key in a `data` object built before
  the call, or spreading another, escapes the excess-property check. That is an open choice
  for the owner.
- **Each answer a client file reads has a `<Name>Response` typedef,** derived from the
  functions that build it and checked with `/** @satisfies {…} */` on its `res.json(...)`, so
  a missing or misspelled field fails the typecheck. A route whose body no client file reads
  gets none. The client takes these types up in the pages phase.
- **Patterns.**
  - G: a route module's `app` and a `<Name>Deps` typedef, each member typed by `typeof` or
    `ReturnType`; a grouping file takes the intersection of its registrars'
    `Parameters<…>[1]`.
  - H: the Prisma types above.
  - I: a defaulted parameter typed as its callers pass it, cast only where `{}` does not fit.
  - J: a no-op placeholder typed as what replaces it.
  - K: a value another check guarantees, cast in place with that check named.
  - L: state declared at its first value.
- **What the proof caught.** Wrapping `a?.b` in a cast splits the optional chain, so the cast
  goes on `a`. Prettier can move a cast's comment out of `...(x || y)`, so a cast is re-read
  after formatting. An untyped `@param deps` line shadows a typed one written after it.

## The pages, the tests and checkJs on (phase 5 and M4)

Decided 2026-11-19, `docs/specs/2026-11-19-pages-tests-and-checkjs-design.md`, and applied
over #433 to #457, which the plan lists. Every file under `client/src` and `server/src`,
source and tests, is checked: the client's pages, both workspaces' tests, and then M4, which
turned `checkJs` on in all four configs and removed all 409 pragmas. Each PR was proved
annotation only by syntax trees identical to `main`'s, a byte-identical client build and the
same test counts and coverage, except where a PR says what it changed and why.

- **Two programs per workspace.** `tsconfig.json` is the source program and leaves the tests
  out. `tsconfig.test.json` extends it and takes the tests in. Through phase 5 it turned
  `noImplicitAny` off, so a mock's untyped parameter could stay `any` while a fixture or a
  call was still checked against the real types. Full strict would then have added about
  2,450 annotations, mostly on `vi.fn` callbacks (the owner's choice). It is on since
  2026-11-28; see "noImplicitAny in the tests" below.
- **What `noImplicitAny: false` left open, and what held it.** A `let` with no initializer
  and a named helper's parameter were `any`, so each `let` in a test names its type and each
  helper types its parameters, both held by repo-invariant tests (decided 2026-11-23). A field
  read through a JavaScript function's inferred return type was not checked, so a misspelled
  one read as `any`. With the option on, the compiler types each such `let` from what is
  assigned to it and reports one it cannot, so the `let` test was retired (#464). The helper
  test stays: a parameter defaulted to `{}` is typed `{}`, which takes almost any argument,
  so only its `@param` checks what a caller passes.
- **Source passes both programs.** The test program checks each source file a test imports,
  so 21 server declarations gained a type there while its options were relaxed.
- **`@types/supertest`** is a server dev dependency, so each `supertest` call and the answer
  it reads are checked.
- **The client reads each answer through its type.** A success read is cast in place to
  `Wire<XResponse>`, which is `T` when no field of it is `any`, `Date` or `Decimal` and fails
  the typecheck otherwise, naming the field. An error read is cast to `ErrorBody`, beside the
  server's error sender. A repo-invariant test holds every `.json()` read in the client to one
  or the other.
- **Patterns,** beside phase 3's A to F and phase 4's G to M:
  - N: an answer read, cast in place through `Wire`.
  - O: an error read, cast to `ErrorBody`.
  - P: a test fixture declared with its type, or cast in place where it is deliberately
    partial, one comment per file; deliberately bad input goes through `unknown`.
  - Q: a DOM lookup in a test, cast to the element the test expects.
  - R: a mock typed as the function it stands in for.
- **Test fakes** (the owner's choice, 2026-11-25). A logger is a real silent pino with spies.
  A stub service or partial dependency object is checked by `@satisfies` before its cast,
  where its type lets a member's name be checked. The services built from stubs are built
  from the app's real dependencies, through `services/external/__tests__/externalDeps.js`,
  for which `toPositiveInt` moved from `index.js` to `dashboardDataBuildersService.js`.
- **What the proof caught.** Prettier moves a cast off a JSX spread in every form, so a
  spread is never cast; a test's partial props are cast where they are given. A cast keeps a
  literal such as `false`, so a whole fixture can fail a cast that a declared `@type` passes.
  A tag on a stub function does not reach its parameters, and the redis client's `keyof` is
  effectively `string`, so neither is tagged.
- **What stays out:** `e2e/`, `scripts/`, `server/scripts/` and the config files
  (`vite.config.js`, `vitest.config.js`, `eslint.config.js`, `playwright.config.js`,
  `server/vitest.setup.js`).

## noImplicitAny in the tests (2026-11-28)

Decided by the owner on 2026-11-26, after D1 closed, and applied by #462 (the server's tests)
and #463 (the client's tests, then the option in both test configs). Turned on in a scratch
copy of the test configs, it reported 343 errors, 202 on the server and 141 on the client:
mostly untyped mock and callback parameters, arrays declared empty, and reads by a key
typed `string`. A probe showed the gap that settled it: with the option off, a misspelled
field read through a JavaScript function's inferred return type passes; with it on, it is
TS2551. No such misspelling was hiding in the tests.

- **Annotation only.** Each PR was proved as phase 5's were: syntax trees identical to
  `main`'s, the same test counts and coverage, and a mutation per file.
- **A mocked component's props** are typed by the holder that keeps them
  (`typeof holder.props`), or by the component's own `Parameters`.
- **A `test.each` table of keys** is a `/** @type {const} */` list, so each key indexes as
  one of its literals rather than as a `string`.
- **A stub's answer read for a field its type lacks** is cast through `unknown` at the read,
  with one comment per file, as pattern P casts a partial fixture.
