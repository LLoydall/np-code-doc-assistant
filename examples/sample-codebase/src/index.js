const express = require("express");
const { TaskStore } = require("./tasks");

const app = express();
app.use(express.json());

const store = new TaskStore();

/** List all tasks, optionally filtered by ?done=true|false */
app.get("/tasks", (req, res) => {
  const { done } = req.query;
  let tasks = store.list();
  if (done !== undefined) {
    const wanted = done === "true";
    tasks = tasks.filter((t) => t.done === wanted);
  }
  res.json(tasks);
});

/** Create a task. Body: { title: string } */
app.post("/tasks", (req, res) => {
  const { title } = req.body ?? {};
  if (!title || typeof title !== "string") {
    return res.status(400).json({ error: "title is required" });
  }
  res.status(201).json(store.create(title));
});

/** Mark a task done. */
app.post("/tasks/:id/complete", (req, res) => {
  const task = store.complete(Number(req.params.id));
  if (!task) return res.status(404).json({ error: "not found" });
  res.json(task);
});

/** Delete a task. */
app.delete("/tasks/:id", (req, res) => {
  const removed = store.remove(Number(req.params.id));
  res.status(removed ? 204 : 404).end();
});

const port = process.env.PORT ?? 3000;
app.listen(port, () => console.log(`task-tracker listening on :${port}`));
