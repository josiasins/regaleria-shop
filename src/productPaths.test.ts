import {expect,it} from "vitest";
import type {Product} from "./types";
import {assignPaths} from "./productPaths.mjs";
import {currentProductId} from "./productLinks";

it("keeps published URLs stable across edits, duplicate names and changes in ordering",()=>{
  const a = {id:"local_prod_12345678-001", name:"Tazón & Té"} as Product;
  const b = {...a,id:"local_prod_12345678-002"};
  const paths = assignPaths([a,b]);
  expect(paths[a.id]).toBe("tazon-te");
  expect(paths[b.id]).not.toBe(paths[a.id]);
  expect(assignPaths([b,{...a,name:"Taza nueva"}],paths)).toEqual(paths);
  expect(Object.keys(assignPaths([a],paths))).toEqual([a.id]);
});
it("keeps the old preview URL compatible",()=>{
  history.replaceState({},"","/?producto=otro~abc123");
  expect(currentProductId()).toBe("abc123");
  history.replaceState({},"","/");
});
