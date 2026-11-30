import { demoSession } from "./prod.mjs";
const a = await demoSession();
const me = await a("/api/account"); console.log("account", me.status, JSON.stringify(me.body)?.slice(0, 300));
const st = await a("/api/students"); console.log("students", st.status);
const list = Array.isArray(st.body) ? st.body : st.body?.students ?? [];
for (const s of list) console.log(s.id, s.name, s.age, s.level, s.goal, s.archivedAt ? "ARCHIVED" : "", s.shortTasks ? "short" : "", s.look ?? "", s.theme?.name ?? s.theme?.title ?? "");
