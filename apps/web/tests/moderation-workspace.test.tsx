import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, configure, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ModerationWorkspace } from "../src/components/moderation/workspace.tsx";
import { ModerationSignIn } from "../src/components/moderation/sign-in.tsx";

const contribution = {
  id: "2584d6b5-afc3-4a96-985d-72ae136f1c9a",
  title: "La Glacière",
  type: "correction",
  status: "pending",
  createdAt: "2026-12-15T09:00:00.000Z",
  revision: 3,
  description: "The proposed spelling matches the source.",
  source: "javascript:alert(1)",
  comparison: [{ label: "name", current: "La Glacière", proposed: "Glacière" }],
  history: [],
};

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", window.location.pathname);
});
configure({ asyncUtilTimeout: 7000 });

test("a reviewer can reopen an existing POI to correct its GPS", async context => {
  const previous=globalThis.FormData;
  globalThis.FormData=window.FormData;
  context.after(()=>{globalThis.FormData=previous;});
  window.history.replaceState(null,"","?review=resolved&rp=4&rq=old");
  let categoryLoads=0;
  context.mock.method(globalThis,"fetch",async (path:string) => {
    if(path==="/staff/poi-categories") categoryLoads++;
    if(path==="/staff/places/drafts") return Response.json({id:"new-draft"},{status:201});
    if (path.startsWith("/staff/pois")) return Response.json({total:1,items:[{id:"xyz",name:"Hôtel test",parent:"Bacongo",
      parentId:"parent",category:"hotel",revision:1,description:"Test",source:"Archives",location:{role:"entrance",latitude:-4.25,longitude:15.27}}]});
    return Response.json({items:[]});
  });
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{gcTime:0}}})}>
    <ModerationWorkspace locale="fr" initialSession={{member:{roles:["reviewer"]},csrfToken:"test"}} />
  </QueryClientProvider>);
  const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"Lieux"}));
  await user.click(await screen.findByRole("button",{name:"Modifier Hôtel test"}));
  assert.equal((await screen.findByLabelText("Latitude") as HTMLInputElement).value,"-4.25");
  await user.click(screen.getByRole("button",{name:"Soumettre la modification"}));
  await screen.findByText(/Modification envoyée/);
  assert.equal(categoryLoads,1);
  await user.click(screen.getByRole("button",{name:"Contributions"}));
  assert.equal(screen.getByRole("button",{name:"À examiner"}).getAttribute("aria-pressed"),"true");
  assert.equal(window.location.search,"?view=queue");
});

test("a publisher creates a category through the category panel", async context => {
  const previous = globalThis.FormData;
  globalThis.FormData = window.FormData;
  context.after(() => { globalThis.FormData = previous; });
  let body: unknown;
  context.mock.method(globalThis,"fetch",async (path:string,options:RequestInit) => {
    if (path === "/staff/poi-categories" && options?.method === "POST") {
      body = JSON.parse(String(options.body));
      assert.equal(new Headers(options.headers).get("x-242places-csrf"),"test");
      return Response.json({code:"market-test",fr:"Marché local",en:"Marché local"},{status:201});
    }
    if(path==="/staff/poi-categories/market-test" && options.method==="DELETE"){
      return new Response(null,{status:204});
    }
    if (path === "/staff/poi-categories") return Response.json({items:[]});
    return Response.json({items:[]});
  });
  render(<ModerationWorkspace locale="fr" initialSession={{member:{roles:["publisher"]},csrfToken:"test"}} />);
  const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"Catégories de lieux"}));
  assert.ok(screen.getByRole("heading",{name:"Catégories de lieux"}));
  await user.click(await screen.findByRole("button",{name:"Ajouter une catégorie"}));
  await user.type(screen.getByLabelText("Nom de la catégorie"),"Marché local");
  const code=screen.getByRole("textbox",{name:"Code"});
  assert.equal((code as HTMLInputElement).value,"marche-local");
  await user.clear(code);
  await user.type(code,"market-test");
  await user.click(screen.getByRole("button",{name:"Créer la catégorie"}));
  assert.deepEqual(body,{code:"market-test",name:"Marché local"});
  await user.click(await screen.findByRole("button",{name:"Supprimer Marché local"}));
  await user.click(screen.getByRole("button",{name:"Confirmer la suppression"}));
  await screen.findByText(/Catégorie supprimée/);
  assert.equal(screen.queryByText("Marché local"),null);
});

test("an in-use category stays visible with instructions to unlink it",async context=>{
  context.mock.method(globalThis,"fetch",async(path:string,options:RequestInit)=>{
    if(path!=="/staff/poi-categories" && options?.method!=="DELETE")return Response.json({items:[]});
    if(options?.method==="DELETE")return new Response(null,{status:409});
    return Response.json({items:[{code:"market",fr:"Marché",en:"Market"}]});
  });
  render(<ModerationWorkspace locale="fr" initialSession={{member:{roles:["publisher"]},csrfToken:"test"}} />);
  const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"Catégories de lieux"}));
  await user.click(await screen.findByRole("button",{name:"Supprimer Marché"}));
  await user.click(screen.getByRole("button",{name:"Confirmer la suppression"}));
  assert.match((await screen.findByRole("alert")).textContent??"",/utilisée/);
  assert.equal(screen.queryByText(/action est définitive/),null);
  await user.click(screen.getByRole("button",{name:"Annuler"}));
  assert.ok(screen.getByRole("cell",{name:"Marché"}));
});

test("the places table offers direct creation and a reversible empty search",async context=>{
  context.mock.method(globalThis,"fetch",async()=>Response.json({items:[],total:0}));
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{gcTime:0}}})}><ModerationWorkspace locale="fr" initialSession={{member:{roles:["reviewer"]},csrfToken:"test"}} /></QueryClientProvider>);
  const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"Lieux"}));
  await screen.findByText("Aucun lieu approuvé");
  await user.type(screen.getByRole("searchbox"),"x");
  await user.click(await screen.findByRole("button",{name:"Effacer la recherche"}));
  await user.click(screen.getByRole("button",{name:"Ajouter un lieu"}));
  await screen.findByLabelText("Quartier ou village");
});

test("approved places expose a photo viewer and submit withdrawals for review",async context=>{
  window.history.replaceState(null,"","?review=resolved&rp=4&rq=old");
  let draft: {type:string;baseRevision:number}|undefined;
  context.mock.method(globalThis,"fetch",async(path:string,options:RequestInit)=>{
    if(path==="/staff/places/drafts"){draft=JSON.parse(String(options.body));return Response.json({id:"draft"});}
    if(path.startsWith("/staff/pois"))return Response.json({total:1,items:[{id:"poi",name:"Hôtel test",category:"hotel",revision:3,
      parent:"Bacongo",parentId:"parent",source:"Test",photos:[{id:"first",slot:1},{id:"first",slot:2}]}]});
    return Response.json({items:[]});
  });
  render(<ModerationWorkspace locale="fr" initialSession={{member:{roles:["reviewer"]},csrfToken:"test"}} />);
  const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"Lieux"}));
  await user.click(await screen.findByRole("button",{name:"Photos de Hôtel test"}));
  await user.click(screen.getByRole("button",{name:"Photo suivante"}));
  await screen.findByText("2 / 2");
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button",{name:"Retirer Hôtel test"}));
  await user.type(screen.getByLabelText("Motif du retrait"),"Fermeture définitive");
  await user.click(screen.getByRole("button",{name:"Demander le retrait"}));
  await screen.findByText(/Retrait envoyé/);
  assert.ok(draft);
  assert.equal(draft.type,"withdraw-poi");
  assert.equal(draft.baseRevision,3);
  await user.click(screen.getByRole("button",{name:"Contributions"}));
  assert.equal(window.location.search,"?view=queue");
});

test("a publisher confirms a pending change before withdrawing without a reason",async context=>{
  let body:Record<string,unknown>={};
  context.mock.method(globalThis,"fetch",async(path:string,options:RequestInit)=>{
    if(path==="/staff/places/drafts"){
      body=JSON.parse(String(options.body));return Response.json({id:"draft",applied:true});
    }
    if(path.startsWith("/staff/pois")&&!body.type)return Response.json({total:1,items:[{id:"poi",name:"Café",category:"cafe",
      revision:3,parent:"Bacongo",parentId:"parent",pending:"ticket:1"}]});
    return Response.json({items:[],total:0});
  });
  render(<ModerationWorkspace locale="fr" initialSession={{member:{roles:["publisher"]},csrfToken:"test"}} />);
  const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"Lieux"}));
  await user.click(await screen.findByRole("button",{name:"Retirer Café"}));
  assert.equal(screen.queryByLabelText("Motif du retrait"),null);
  const button=screen.getByRole("button",{name:"Retirer le lieu"});
  assert.ok((button as HTMLButtonElement).disabled);
  await user.click(screen.getByRole("checkbox",{name:/Remplacer/}));
  await user.click(button);
  await screen.findByText("Lieu retiré.");
  assert.equal(body.replacePending,"ticket:1");
  await screen.findByText("Aucun lieu approuvé");
});

test("an anonymous visitor sees only the sign-in action", async (context) => {
  const fetch = context.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status: 401 }),
  );
  render(<ModerationWorkspace locale="fr" />);

  const signIn = await screen.findByRole("link", { name: "Se connecter avec Google" });
  assert.equal(signIn.getAttribute("href"), "/staff/auth/start");
  assert.equal(screen.queryByRole("navigation"), null);
  assert.equal(fetch.mock.callCount(), 1);
});

test("sign-in feedback leaves a way to retry or select another Google account", () => {
  const { rerender } = render(<ModerationSignIn locale="fr" reason="retry" />);
  assert.match(screen.getByRole("alert").textContent ?? "", /connexion a échoué/i);
  assert.equal(screen.getByRole("link", { name: "Se connecter avec Google" }).getAttribute("href"), "/staff/auth/start");

  rerender(<ModerationSignIn locale="en" reason="cancelled" />);
  assert.match(screen.getByRole("alert").textContent ?? "", /sign-in was cancelled/i);

  rerender(<ModerationSignIn locale="fr" reason="denied" />);
  assert.match(screen.getByRole("alert").textContent ?? "", /compte Google n’est pas autorisé/i);
  assert.equal(screen.getByRole("link", { name: "Se connecter avec Google" }).getAttribute("href"), "/staff/auth/start");
});

test("displays evidence as text and approves the selected revision with CSRF protection", async (context) => {
  const requests: Array<{ path: string; options: RequestInit | undefined }> = [];
  let approved = false;
  context.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    requests.push({ path, options });
    if (path === "/staff/session") {
      return Response.json({ member: { roles: ["reviewer"] }, csrfToken: "fixture-csrf" });
    }
    if (path === "/staff/contributions?status=pending&page=1") {
      return Response.json({ items: approved ? [] : [contribution] });
    }
    if (path === "/staff/contributions?status=resolved&page=1") {
      return Response.json({ items: approved ? [{ ...contribution, status: "approved" }] : [] });
    }
    if (path === "/staff/contributions/" + contribution.id) return Response.json(contribution);
    if (path.endsWith("/decision")) {
      approved = true;
      return Response.json({});
    }
    throw Error("Unexpected request: " + path);
  });
  const user = userEvent.setup();
  render(<ModerationWorkspace locale="fr" />);

  const queue = await screen.findByRole("table", { name: "Contributions" });
  assert.equal(screen.queryByRole("table", { name: "Comparaison des données" }), null);
  assert.ok(screen.getByRole("button", { name: "Ajouter une localité" }));
  assert.ok(screen.getByRole("button", { name: "Ajouter un lieu" }));
  await user.click(await within(queue).findByRole("button", { name: "Ouvrir La Glacière" }));
  const drawer = await screen.findByRole("dialog", { name: "Dossier de contribution" });
  assert.ok(await within(drawer).findByText("Actuellement: La Glacière"));
  assert.equal(within(drawer).queryByRole("table"), null);
  assert.equal(screen.getByText(contribution.source).tagName, "P");
  assert.equal(screen.queryByRole("link", { name: contribution.source }), null);
  assert.equal(screen.queryByText("Relecteur"), null);
  assert.equal(screen.queryByText("Espace éditorial"), null);
  await user.click(screen.getByRole("button", { name: "Approuver" }));
  const confirm = screen.getByRole("button", { name: "Confirmer la décision" }) as HTMLButtonElement;
  assert.equal(confirm.disabled, false);
  await user.click(confirm);
  await screen.findByText("Proposition approuvée. Elle est en attente de publication.");
  const processed = await screen.findByRole("table", { name: "Contributions" });
  await within(processed).findByText("Approuvée");

  const post = requests.find(({ path }) => path.endsWith("/decision"));
  assert.equal(post?.options?.method, "POST");
  assert.equal(new Headers(post?.options?.headers).get("x-242places-csrf"), "fixture-csrf");
  const body = JSON.parse(String(post?.options?.body));
  assert.deepEqual({ ...body, requestId: typeof body.requestId }, {
    decision: "approve", reason: "", revision: 3, requestId: "string",
  });
});

test("approval names a retired category instead of claiming a concurrent edit", async context => {
  context.mock.method(globalThis,"fetch",async (path:string)=>{
    if(path.includes("?status=pending")) return Response.json({items:[contribution]});
    if(path.endsWith("/decision")) return Response.json({error:{code:"POI_CATEGORY_MISSING"}},{status:409});
    return Response.json({...contribution,type:"new-poi",category:"retired"});
  });
  const user=userEvent.setup();
  render(<ModerationWorkspace locale="fr" initialSession={{member:{roles:["reviewer"]},csrfToken:"test"}}/>);
  await user.click(await screen.findByRole("button",{name:"Ouvrir La Glacière"}));
  await user.click(await screen.findByRole("button",{name:"Approuver"}));
  await user.click(screen.getByRole("button",{name:"Confirmer la décision"}));
  assert.match((await screen.findByRole("alert")).textContent ?? "",/catégorie.*existe plus/i);
});

test("a concurrent review refreshes the dossier without overwriting the newer revision", async (context) => {
  let conflict = false;
  context.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/staff/session") return Response.json({ member: { roles: ["publisher"] }, csrfToken: "fixture-csrf" });
    if (path.includes("?status=pending")) return Response.json({ items: [contribution] });
    if (path.endsWith("/decision")) {
      conflict = true;
      return new Response(null, { status: 409 });
    }
    return Response.json({
      ...contribution,
      revision: conflict ? 4 : 3,
      description: conflict ? "Updated proposal." : contribution.description,
    });
  });
  const user = userEvent.setup();
  render(<ModerationWorkspace locale="en" />);

  await user.click(await screen.findByRole("button", { name: "Open La Glacière" }));
  await screen.findByText(contribution.description);
  await user.click(screen.getByRole("button", { name: "Other decisions" }));
  await user.click(await screen.findByRole("menuitem", { name: "Request details" }));
  await user.type(screen.getByLabelText("Reason for the decision"), "Verify again.");
  await user.click(screen.getByRole("button", { name: "Confirm decision" }));
  await screen.findByRole("alert", { name: "" });
  await screen.findByText("This proposal changed. Review the latest version before deciding.");
  await screen.findByText("Updated proposal.");
});
