import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const jobs = cronJobs();
jobs.interval(
  "Expire automation replay records",
  { minutes: 10 },
  internal.automation.cleanup,
  {},
);
export default jobs;
