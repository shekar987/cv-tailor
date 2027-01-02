// POST /api/applications: what a row keeps of what was sent with it.
import { mock, test } from "node:test";
import assert from "node:assert/strict";

test("a row added by hand keeps the name of the CV that was sent, and a cold email counts as one in both spellings", async () => {
  const {NextRequest} = await import("next/server.js");
  const saved:Record<string,unknown>[] = [];
  const db = {from() {
    const query = {
      select:()=>query, eq:()=>query, or:()=>query, order:()=>query, limit:()=>query, range:()=>query,
      insert(row:Record<string,unknown>){saved.push(row);return query;},
      single:async()=>({data:{id:"new"},error:null}), maybeSingle:async()=>({data:null,error:null}),
      then:(done:(value:unknown)=>unknown)=>Promise.resolve({data:[],count:0,error:null}).then(done),
    };
    return query;
  }};
  const auth = mock.module(new URL("../src/lib/routeAuth.ts",import.meta.url).href,{namedExports:{
    signedIn:async()=>({userId:"owner",email:"owner@example.test",supabase:db}),
    unauthorized:()=>new Response(null,{status:401}),invalidBody:()=>new Response(null,{status:400}),
    readJsonBody:(request:Request)=>request.json(),
  }});
  try {
    const {POST} = await import("../src/app/api/applications/route.ts");
    const add = async (extra:object) => {
      const response = await POST(new NextRequest("https://example.test/api/applications",{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({company_name:"Oakline",role:"Writer",status:"applied",date_applied:"2026-12-30",...extra})}));
      assert.equal(response.status,200,await response.clone().text());
      return saved.at(-1)!;
    };
    const byHand = await add({cv_reference:"Alex_Morgan_CV.pdf | AB:A",tailor_session_id:"made-up"});
    assert.deepEqual([byHand.source,byHand.cv_reference,byHand.tailor_session_id],["manual","Alex_Morgan_CV.pdf | AB:A",null]);
    for (const source of ["cold-email","cold_email"]) assert.equal((await add({source})).source,"cold-email",source);
    assert.equal((await add({source:"elsewhere"})).source,"manual");
  } finally {auth.restore();}
});
