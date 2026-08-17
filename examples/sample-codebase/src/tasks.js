/**
 * In-memory task store. Tasks look like { id, title, done, createdAt }.
 * Ids are monotonically increasing integers.
 */
class TaskStore {
  constructor() {
    this.tasks = new Map();
    this.nextId = 1;
  }

  list() {
    return [...this.tasks.values()];
  }

  create(title) {
    const task = {
      id: this.nextId++,
      title,
      done: false,
      createdAt: new Date().toISOString(),
    };
    this.tasks.set(task.id, task);
    return task;
  }

  complete(id) {
    const task = this.tasks.get(id);
    if (!task) return null;
    task.done = true;
    return task;
  }

  remove(id) {
    return this.tasks.delete(id);
  }
}

module.exports = { TaskStore };
