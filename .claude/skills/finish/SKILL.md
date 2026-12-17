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
5. Только после строки `прод на <sha> (потомок merge <sha>)` — handoff (ниже), память `next-session-handoff`, `git fetch origin main:main` (иначе следующий guard встанет на отставшем main).
6. Отчет: PR, «прод на <sha>, версия X» (не «прод проверен»: проверены деплой и SHA сборки, не поведение), хвосты.

## Если скрипт остановился

Исправить причину и запустить ту же команду: влитый PR он не вливает повторно, а продолжает со сверки tree. Стоп `pr` «уже влит, но HEAD не его голова» — новая ветка от `origin/main`, шаги 1–4 заново с новым PR; старый номер не повторять.

- `guard`: показать список пользователю. `--force <id>` — только после OK на этот список. Новая причина дает новый стоп и новый id, нужен новый OK. Дописать id к той же команде.
- `sql`: PR трогает `supabase/`. SQL на прод не применять. `--sql-applied` — только после слов пользователя «SQL применён».
- `infra`: PR трогает гарды (`.github/`, `scripts/`, `.claude/`, `.agents/`, `package*.json`, `vercel.json`, `*.config.*`, `AGENTS.md`) или неопознанные пути. Показать список пользователю. `--infra-ok <sha7>` — только после OK; новый push меняет sha7, нужен новый OK.
- `main`: `git merge origin/main` (без rebase и force-push), gate, push.
- `ci`: починить в ветке, закоммитить, запушить.
- `tree`, `main-ci`, `deploy`, `version` после merge: стоп и отчет — упавший чек, ссылка на лог, команда отката. Ничего не откатывать, не перезапускать, handoff «готово» не коммитить. «идут» или «ждал N мин» без упавших чеков — можно запустить еще раз. Стоп `version` «нет /version.json» до влития PR #64 ожидаем: в отчете «деплой подтвержден GitHub Deployment, SHA прода не сверен».

## Handoff

Единственное, что разрешено пушить в main без PR; в PR задачи не включать. Дерево должно быть чистым.

1. `git fetch origin main`, `git switch --detach origin/main`.
2. Переписать `docs/handoff/current_task.md`: что сделано, версия, хвосты. Незакрытые хвосты из старого текста перенести (`npm run handoff` файл затирает).
3. `git commit -m "docs(handoff): <задача> [skip actions]" -- docs/handoff/current_task.md`. Перед push: `git rev-list --count origin/main..HEAD` = `1` и `git diff --name-only origin/main HEAD` = только `docs/handoff/current_task.md`, иначе стоп и отчёт, ничего не пушить. Затем `git push origin HEAD:main`. Отказ push — заново с шага 1 (новый `switch --detach` на свежий `origin/main`), без rebase/pull ветки задачи и без force.
4. `git switch -` обратно на ветку.

`[skip actions]` отключает только GitHub Actions. Vercel этот коммит все равно задеплоит, это допустимо.

## Откат

Сам не выполнять, дать пользователю готовым текстом, `<sha>` — merge-коммит PR:

```powershell
git fetch origin main && git switch -c revert-<PR> origin/main && git revert --no-edit <sha> && git push -u origin revert-<PR> && gh pr create --base main --fill
```

Если прод сломан и ждать PR нельзя — Vercel Dashboard, Deployments, Instant Rollback на предыдущий деплой.
