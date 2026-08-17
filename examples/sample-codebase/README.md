# task-tracker

A minimal Express API for tracking tasks. Exists so you can try the Code
Documentation Assistant against a local folder without downloading a repo.

## Endpoints

- `GET /tasks` — list tasks, optional `?done=true|false` filter
- `POST /tasks` — create a task, body `{ "title": "..." }`
- `POST /tasks/:id/complete` — mark a task done
- `DELETE /tasks/:id` — delete a task

## Run

```sh
npm install && npm start
```
