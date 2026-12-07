# Passation — finalisation backend/CLI avant le plugin Unreal

Dernière mise à jour : 2026-12-07. À charger au début de la prochaine session.

## Mission en cours

L'auth et les locks du backend sont sécurisés. **Décision du 2026-12-07 : on passe au plugin Unreal.**
Les étapes de finalisation restantes (section « Plus tard ») sont reportées et ne bloquent pas le plugin.

Prochaine étape : démarrer le plugin Unreal (dossier `unreal/`), en commençant par vérifier la version d'Unreal
installée et les interfaces officielles du Source Control Provider (`ISourceControlProvider`,
`ISourceControlModule`), puis un premier module qui se connecte à l'API et affiche l'état des locks.

## Règles de travail

- Commits courts `type(scope): message` en anglais, 2–3 fichiers si possible, **sans trailer `Co-authored-by`**.
- Push direct sur `main` après chaque lot validé.
- Hooks Husky : `pre-commit` lance `go test`, `pnpm --dir api build` et `pnpm --dir api test` ; `commit-msg` vérifie le format.
- Tests d'intégration : `docker compose -f deploy/compose.yaml up -d postgres`, puis
  `DATABASE_URL=postgresql://versity:versity@localhost:5432/versity pnpm --dir api db:migrate`
  et `pnpm --dir api test:integration` (fichiers exécutés en série, base partagée).
- Les tests sous `tests/` ne peuvent pas importer `drizzle-orm` directement (non résolu hors de `api/`).
- La documentation du projet sera écrite plus tard, une fois le contexte stabilisé.

## Décisions prises

| Sujet | Décision |
|---|---|
| Stack | On garde Node/TypeScript/Fastify, PostgreSQL seul (pas de SQLite), Drizzle, SSE, CLI Go. |
| Compatibilité | Aucune donnée réelle : on peut casser schéma, API et flags CLI. |
| Auth | Secret `VERSITY_BOOTSTRAP_SECRET` (≥ 32 caractères) pour créer le premier admin serveur, puis invitations à usage unique, tokens `vst_…` révocables. Plus de login libre par nom. |
| Locks abandonnés | Jamais d'expiration automatique. Sans heartbeat depuis 24 h → `stale: true` seulement ; récupération manuelle par owner/admin du projet, auditée. |
| Chemins | Relatifs au dépôt, `/`, sans `.`/`..`, comparaison insensible à la casse (`path_key`), casse d'origine conservée pour l'affichage. |
| Format API | Réponses JSON en `snake_case`, erreurs `{ "error": "..." }`. |
| Hook si fichier verrouillé par un autre | Bloquer (contournement `--no-verify` documenté comme limite). |
| Hooks existants | Les enchaîner : sauvegarder l'ancien hook et l'appeler après le check Versity. |
| `.versity/project` | Commité (ID projet + URL serveur, jamais de token). |
| SSE | Une seule instance d'API pour le MVP ; garder le polling DB mais le fiabiliser. |
| Migrations | À appliquer automatiquement au démarrage de l'API (pas encore fait). |
| Rate limiting | `@fastify/rate-limit` en mémoire, 10/min/IP sur les routes d'auth. |
| CLI | `--json` sur toutes les commandes, codes de sortie stables. |
| Releases | GitHub Actions, image GHCR, tags `vX.Y.Z` (premier : `v0.1.0`), binaires Win/macOS/Linux via GoReleaser, SHA-256. |
| Module Go | À renommer en `github.com/CapelleGab/versity`. |
| Licence | MIT (modifiable par l'utilisateur). |

## Fait dans cette session (poussé sur `main`)

### Authentification (`48edd9d` → `fe82f4c`)
- Tables `invitations`, colonne `users.is_admin`, index sur `sessions`.
- Routes : `POST /api/v1/auth/bootstrap`, `/auth/register`, `/auth/tokens`, `/auth/logout-all`,
  `POST /api/v1/invitations` (admin), `DELETE /api/v1/users/:userId/sessions` (admin). `/auth/login` supprimé.
- Bootstrap atomique (advisory lock), invitation consommée atomiquement, tokens hachés SHA-256, format strict.
- Nettoyage des sessions/invitations expirées au démarrage puis toutes les heures (`api/src/server.ts`).
- CLI : `versity bootstrap`, `login --invitation CODE --name NAME`, `login --token-stdin`, `invite`, `token create`,
  `logout --all`. Le client Go remonte le message d'erreur du serveur (`cli.APIError`).
- Compose transmet `VERSITY_BOOTSTRAP_SECRET`.

### Locks (`a9c82c7` → `5099dfb`)
- Colonnes `locks.path_key` et `last_heartbeat_at`, suppression de `expires_at`, index unique actif sur `(project_id, path_key)`.
- `api/src/asset-paths.ts` : normalisation et validation des chemins.
- Toutes les opérations sont limitées au projet de la route (corrige la récupération d'un lock d'un autre projet).
- 409 renvoie le lock existant (propriétaire, nom). Heartbeat hors audit.
- Projets et membres en `snake_case`, validation des corps et des rôles.
- CLI : comparaison des chemins identique au serveur, identité via `/auth/me` si le token vient de `VERSITY_TOKEN`.

### Tests
- Unitaires API : 18. Intégration API : 25 (`auth.test.ts`, `locks.test.ts`, `projects.test.ts`, helpers dans `helpers.ts`).
- Unitaires Go : client (register, erreurs, me) et `CheckFiles`.

## Plus tard (reporté, non bloquant pour le plugin)

1. **SSE** (`api/src/app.ts`, route `/api/v1/projects/:projectId/events`) : reprise via `Last-Event-ID`,
   pas d'événements manqués ni dupliqués (curseur `created_at` + `id`), ensemble `sent` borné (fuite mémoire actuelle),
   nettoyage du timer, plusieurs clients, tests.
2. **Hooks Git** (`cli/git.go`) : chemins avec espaces (`set -- $files` casse), pre-push basé sur les refs reçues
   sur stdin au lieu de `HEAD~1`, chemin du binaire entre guillemets, enchaînement d'un hook existant, ne vérifier
   que les fichiers ajoutés/modifiés/supprimés, message d'erreur clair (qui détient le lock), compat Windows (Git Bash).
3. **Husky** (`.husky/pre-commit`) : `gofmt -w` + `git add` indexe des modifications non voulues → vérifier seulement
   (`gofmt -l`) ; la recherche de fichiers Go ignore `main.go` à la racine.
4. **CLI** : `--json` partout, codes de sortie stables, `doctor` vérifie le dépôt Git, Git LFS installé/initialisé et
   `.gitattributes` pour `.uasset`/`.umap`, commandes de gestion des membres, configuration de projet locale, tests.
5. **Docker / déploiement** : appliquer les migrations au démarrage et copier `api/drizzle/` dans l'image,
   `trustProxy` configurable (rate limit derrière un reverse proxy), parsing de `VERSITY_HTTP_ADDR` (`:8080`),
   `.dockerignore`, healthcheck.
6. **CI et releases** : workflows API (build, tests unitaires, intégration avec service PostgreSQL), CLI (vet, tests,
   build multi-OS), build Docker, `docker compose config`, release sur tag (GHCR + GoReleaser + SHA-256 + notes).
7. **Dépôt** : renommer le module Go, ajouter `LICENSE` (MIT), créer un `CLAUDE.md` court.

## Points à garder en tête

- `expired` et `heartbeat` restent dans les enums PostgreSQL mais ne sont plus utilisés.
- Le commit `07dbc62` seul ne compile pas (dépend de `aaa580d`) ; `main` est correct.
- Le seuil « stale » de 24 h est fixé dans `api/src/repositories/locks.ts` (`lockStaleAfterMs`).
- Un hook Claude de l'environnement lance ESLint, qui n'est pas installé dans le projet : message sans effet.
- Docker Desktop et le conteneur `deploy-postgres-1` ont été démarrés pendant la session.
