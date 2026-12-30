import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StaffCatalog } from "../src/components/moderation/staff-catalog.tsx";
import { StaffPlacePanel } from "../src/components/moderation/place-draft.tsx";

afterEach(cleanup);

test("GPS is optional, paired and editable before a place correction", async context => {
  const previous = globalThis.FormData;
  globalThis.FormData = window.FormData;
  context.after(() => { globalThis.FormData = previous; });
  const submissions:Record<string,unknown>[] = [];
  context.mock.method(globalThis,"fetch",async (path:string,init:RequestInit) => {
    if(path==="/staff/poi-categories") return Response.json({items:[{code:"hotel",fr:"Hôtel",en:"Hotel"}]});
    submissions.push(JSON.parse(String(init.body)));
    return Response.json({id:"draft"},{status:201});
  });
  const user=userEvent.setup();
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{gcTime:0}}})}><StaffPlacePanel locale="fr" poi
    record={{id:"point",name:"Hôtel test",revision:3,category:"hotel",parentId:"test",parent:"Bacongo",description:"Test",source:"Archives"}}
    session={{member:{roles:["reviewer"]},csrfToken:"test"}} onExpired={()=>assert.fail()} onCreated={()=>{}} /></QueryClientProvider>);
  assert.ok(screen.getByRole("button",{name:"Ouvrir la carte"}));
  await user.type(screen.getByLabelText("Latitude"),"-4,3");
  await user.click(screen.getByRole("button",{name:"Soumettre la modification"}));
  assert.ok(screen.getByRole("alert"));
  assert.equal(submissions.length,0);
  await user.type(screen.getByLabelText("Longitude"),"15.25");
  await user.click(screen.getByRole("radio",{name:"Entrée"}));
  await user.type(screen.getByLabelText("Adresse"),"12 rue Test");
  await user.click(screen.getByRole("button",{name:"Soumettre la modification"}));
  const body = submissions[0];
  assert.deepEqual(body?.location,{latitude:-4.3,longitude:15.25,role:"entrance"});
  assert.equal(body?.type,"edit-poi");
  assert.equal(body?.baseRevision,3);
  assert.equal(body?.address,"12 rue Test");
});

test("a publisher sees archive in the menu, but only restores and views an archived row",async context=>{
  context.mock.method(globalThis,"fetch",async()=>Response.json({total:2,items:[
    {id:"city",name:"Ville",kind:"commune",archived:false},{id:"old",name:"Ancienne",kind:"commune",archived:true}
  ]}));
  render(<StaffCatalog locale="fr" session={{member:{roles:["publisher"]},csrfToken:"test"}} onExpired={()=>assert.fail()}/>);
  const user=userEvent.setup();
  const menu=await screen.findByRole("button",{name:"Actions pour Ville"});
  assert.ok(screen.getByRole("button",{name:"Rétablir Ancienne"}));
  assert.ok(screen.getByRole("link",{name:"Fiche publique de Ancienne"}));
  assert.equal(screen.queryByRole("button",{name:"Actions pour Ancienne"}),null);
  menu.focus();
  await user.keyboard("{Enter}");
  assert.ok(await screen.findByRole("menuitem",{name:"Archiver"}));
  await user.keyboard("{Escape}");
  assert.equal(document.activeElement,menu);
});

test("archive explains why an active place protects a locality",async context=>{
  context.mock.method(globalThis,"fetch",async (_path:string,options:RequestInit)=>
    options.method==="PATCH" ? Response.json({error:{code:"has-places"}},{status:409}) :
      Response.json({total:1,items:[{id:"area",name:"Quartier",kind:"neighborhood",archived:false}]}));
  render(<StaffCatalog locale="fr" session={{member:{roles:["publisher"]},csrfToken:"test"}} onExpired={()=>assert.fail()}/>);
  const user=userEvent.setup();
  await user.click(await screen.findByRole("button",{name:"Actions pour Quartier"}));
  await user.click(await screen.findByRole("menuitem",{name:"Archiver"}));
  await user.click(await screen.findByRole("button",{name:"Confirmer l’archivage"}));
  assert.match((await screen.findByRole("alert")).textContent ?? "",/lieux actifs/);
});

test("publisher confirms the exact pending locality change and saves without opening Contributions", async context => {
  const previous = globalThis.FormData;
  globalThis.FormData = window.FormData;
  context.after(() => { globalThis.FormData = previous; });
  let body: Record<string, unknown> | undefined;
  context.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (path.startsWith("/staff/catalog?")) return Response.json({total:1,items:[
      {id:"city",name:"Ville",kind:"commune",archived:false,pending:"change:2",revision:4,description:"Existing"}
    ]});
    if (path === "/staff/places/drafts") {
      body = JSON.parse(String(init.body));
      return Response.json({id:"change",applied:true});
    }
    return Response.json({source:"Archives"});
  });
  render(<StaffCatalog locale="fr" session={{member:{roles:["publisher"]},csrfToken:"test"}} onExpired={()=>assert.fail()}/>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button",{name:"Actions pour Ville"}));
  await user.click(await screen.findByRole("menuitem",{name:"Modifier"}));
  const save = await screen.findByRole("button",{name:"Enregistrer"});
  assert.ok(save.hasAttribute("disabled"));
  await user.click(screen.getByLabelText("Remplacer la demande en attente"));
  await screen.findByDisplayValue("Existing");
  await user.click(save);
  await screen.findByText("Localité modifiée.");
  assert.equal(body?.replacePending,"change:2");
  assert.equal(body?.baseRevision,4);
});

test("catalogue creates an attached POI through the shared draft panel", async context => {
  const previous = globalThis.FormData;
  globalThis.FormData = window.FormData;
  context.after(() => { globalThis.FormData = previous; });
  const parent = { id:"05d80510-ca0a-4fee-ae4f-44f17e3a8173", kind:"arrondissement", name:"Bacongo", archived:false };
  let payload: Record<string,unknown> | undefined;
  context.mock.method(globalThis,"fetch",async (path:string, init:RequestInit) => {
    if (path === "/staff/poi-categories") return Response.json({ items:[{code:"local-market",fr:"Marché local",en:"Local market"}] });
    if (path.startsWith("/staff/catalog?")) return Response.json({total:1,items:[parent]});
    assert.equal(path,"/staff/places/drafts");
    assert.equal(new Headers(init.headers).get("x-242places-csrf"),"test");
    payload = JSON.parse(String(init.body));
    return Response.json({id:"synthetic-draft"}, {status:201});
  });
  const user = userEvent.setup();
  const client = new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}});
  render(<QueryClientProvider client={client}><StaffCatalog locale="fr" session={{member:{roles:["reviewer"]},csrfToken:"test"}}
    onExpired={() => assert.fail("Session expired")} /></QueryClientProvider>);
  await user.click(await screen.findByRole("button",{name:"Actions pour Bacongo"}));
  assert.equal(screen.queryByRole("menuitem",{name:"Archiver"}),null);
  await user.click(await screen.findByRole("menuitem",{name:"Ajouter un lieu"}));
  await screen.findByRole("dialog", { name: "Ajouter un lieu" });
  assert.equal((screen.getByLabelText("Quartier ou village") as HTMLInputElement).value,"Bacongo");
  assert.equal(screen.queryByLabelText("Type de localité"),null);
  assert.ok(screen.getByText("Photos du lieu"));
  await user.type(screen.getByLabelText("Nom du lieu"),"Marché test");
  await user.type(screen.getByRole("combobox",{name:"Catégorie du lieu"}),"marche");
  await user.click(await screen.findByRole("option",{name:"Marché local"}));
  assert.equal((screen.getByLabelText("Description") as HTMLTextAreaElement).required,false);
  await user.click(screen.getByRole("button",{name:"Créer le brouillon"}));
  await screen.findByText(/Lieu envoyé dans Contributions/);
  assert.deepEqual({...payload,requestId:typeof payload?.requestId},{type:"new-poi",category:"local-market",
    title:"Marché test",description:"",parentId:parent.id,source:"",requestId:"string"});
});

test("published photos are removable and restorable locally until the edit is submitted", async context => {
  const previousFormData = globalThis.FormData;
  globalThis.FormData = window.FormData;
  context.after(() => { globalThis.FormData = previousFormData; });
  const requests: Record<string, unknown>[] = [];
  const placeId = "05d80510-ca0a-4fee-ae4f-44f17e3a8173";
  context.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    assert.equal(path, "/staff/places/drafts");
    requests.push(JSON.parse(String(options.body)));
    return Response.json({ id: placeId }, { status: 201 });
  });
  render(<StaffPlacePanel locale="fr" session={{ member: { roles: ["reviewer"] }, csrfToken: "test" }} onCreated={() => {}} onExpired={() => {}}
    existing={{ id: placeId, name: "Bacongo", source: "Archives", photos: [
      { id: "photo-a", src: "/media/test-a.webp" }, { id: "photo-b", src: "/media/test-b.webp" },
    ] }} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Marquer la photo 1 à retirer" }));
  await user.click(screen.getByRole("button", { name: "Conserver la photo 1" }));
  await user.click(screen.getByRole("button", { name: "Marquer la photo 2 à retirer" }));
  assert.equal(requests.length, 0);
  await user.type(screen.getByLabelText("Description"), "Cette photo ne représente pas la localité.");
  await user.click(screen.getByRole("button", { name: "Soumettre la modification" }));
  assert.deepEqual(requests[0]?.removedPhotoIds, ["photo-b"]);
});

test("the staff form opens the saved dossier after a CSRF-protected draft request", async (context) => {
  const previousFormData = globalThis.FormData;
  globalThis.FormData = window.FormData;
  context.after(() => { globalThis.FormData = previousFormData; });
  const parentId = "9cb29c35-8069-4c80-9e02-83c4199bddcb";
  const draftId = "1e9f11e8-33ef-4580-979c-5ff39abd32f6";
  const requests: RequestInit[] = [];
  const created: string[] = [];
  context.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (path.startsWith("/staff/catalog?") && path.includes("status=active")) {
      return Response.json({ items: [{ id: parentId, name: "Brazzaville", kind: "commune", parent: "Parent" }] });
    }
    assert.equal(path, "/staff/places/drafts");
    requests.push(options);
    return Response.json({ id: draftId }, { status: 201 });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}>
    <StaffPlacePanel locale="fr"
      session={{ member: { roles: ["reviewer"] }, csrfToken: "local-test-token" }}
      onCreated={(id) => created.push(id)} onExpired={() => assert.fail("Unexpected session expiry")} />
  </QueryClientProvider>);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Nom de la localité"), "Quartier exemple");
  await user.type(screen.getByLabelText("Territoire de rattachement"), "Brazzaville");
  await user.click(await screen.findByRole("option", { name: /Brazzaville/ }));
  await user.type(screen.getByLabelText("Description"), "Un lieu décrit par la source.");
  await user.type(screen.getByLabelText("Source"), "Archives territoriales, page 12");
  await user.click(screen.getByRole("button", { name: "Créer le brouillon" }));
  assert.deepEqual(created, [draftId]);
  assert.equal(new Headers(requests[0]?.headers).get("x-242places-csrf"), "local-test-token");
  assert.deepEqual(
    { ...JSON.parse(String(requests[0]?.body)), requestId: typeof JSON.parse(String(requests[0]?.body)).requestId },
    { parentId, title: "Quartier exemple", description: "Un lieu décrit par la source.",
      source: "Archives territoriales, page 12", placeKind: "neighborhood", requestId: "string" },
  );
});
