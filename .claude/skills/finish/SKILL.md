---
name: finish
description: Завершить задачу в work-tracker-pro - gate, коммит, PR, merge при зеленом CI, деплой на проде, handoff, хвосты. Запускается только вручную.
disable-model-invocation: true
---

# /finish

Механика (guard, класс риска, ожидание чеков, merge, сверка деплоя) в `scripts/finish.cjs`. Остальное делаешь ты.

## Шаги

1. Ветка не `main` и не detached HEAD. `git status`: посторонние файлы — стоп, спросить. `git add` только по именам.
2. `npm run gate` (`-- --bypass-diff-limit` только если пользователь одобрил объём), затем коммит.
3. `node scripts/finish.cjs --guard`, затем `git push -u origin HEAD` и `gh pr create --base main --fill`.
4. `node scripts/finish.cjs <PR>` в фоне (до ~55 минут): класс риска, чеки на SHA головы, squash merge, tree merge = tree головы, CI main, GitHub Deployment `Production`, `commit` в `/version.json` прода. `--dry-run` ничего не вливает и не ждет.
5. Только после строки `прод на <sha> (потомок merge <sha>)` — handoff (ниже), память `next-session-handoff`, `git fetch origin main` (без `:main`, иначе из worktree упадёт, когда корень репо стоит на `main`).
6. Отчет: PR, «прод на <sha>, версия X» (не «прод проверен»: проверены деплой и SHA сборки, не поведение), хвосты.

## Если скрипт остановился

Исправить причину и запустить ту же команду: влитый PR он не вливает повторно, а продолжает со сверки tree. Стоп `pr` «уже влит, но HEAD не его голова» — новая ветка от `origin/main`, шаги 1–4 заново с новым PR; старый номер не повторять.

- `guard`: показать список пользователю. `--force <id>` — только после OK на этот список. Новая причина дает новый стоп и новый id, нужен новый OK. Дописать id к той же команде.
- `sql`: PR трогает `supabase/`. SQL на прод не применять. `--sql-applied` — только после слов пользователя «SQL применён».
- `infra`: PR трогает гарды (`.github/`, `scripts/`, `.claude/`, `.agents/`, `package*.json`, `vercel.json`, `*.config.*`, `AGENTS.md`) или неопознанные пути. Показать список пользователю. `--infra-ok <sha7>` — только после OK; новый push меняет sha7, нужен новый OK.
- `main`: `git merge origin/main` (без rebase и force-push), gate, push.
- `ci`: починить в ветке, закоммитить, запушить.
- `tree`, `main-ci`, `deploy`, `version` после merge: стоп и отчет — упавший чек, ссылка на лог, команда отката. Ничего не откатывать, не перезапускать, handoff «готово» не писать. «идут» или «ждал N мин» без упавших чеков — можно запустить еще раз.

## Handoff

Прямой `git push` в `main` запрещён (Branch Protection блокирует пуши без PR, а `[skip actions]` не отключает обязательный CI).

1. `git fetch origin main` (обновить `origin/main`; не использовать `main:main` из worktree, если корень репо стоит на `main`).
2. Обновить локальный `docs/handoff/current_task.md` в основном корне репозитория (`path.dirname(git rev-parse --git-common-dir)`, файл в `.gitignore`, в git не коммитится и переживает удаление эфемерного worktree): что сделано, SHA прода, версия, незакрытые хвосты, и обновить память `next-session-handoff`.

## Откат

Сам не выполнять, дать пользователю готовым текстом, `<sha>` — merge-коммит PR:

```powershell
git fetch origin main
if ($LASTEXITCODE -eq 0) { git switch -c revert-<PR> origin/main }
if ($LASTEXITCODE -eq 0) { git revert --no-edit <sha> }
if ($LASTEXITCODE -eq 0) { git push -u origin revert-<PR> }
if ($LASTEXITCODE -eq 0) { gh pr create --base main --fill }
```

Если прод сломан и ждать PR нельзя — Vercel Dashboard, Deployments, Instant Rollback на предыдущий деплой.
