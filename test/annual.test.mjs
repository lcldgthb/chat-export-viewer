import test from 'node:test';
import assert from 'node:assert/strict';
import { annualFixture } from '../scripts/annual-fixture.mjs';
import { normalize } from '../src/insights/normalize.mjs';
import { computeAnnual, leaders } from '../src/annual/stats.mjs';
import { classifyUser } from '../src/insights/classify.mjs';

function stats(input,timezone='Asia/Shanghai') {
  const n = normalize(input,{timezone});
  return computeAnnual(n,n.users.map(classifyUser));
}

test('annual: deterministic three-year walkthrough, calendar, evidence and return across years',()=>{
  const s=stats(annualFixture());
  assert.deepEqual(s.years.map(y=>y.count),[205,306,346]);
  assert.equal(s.years.reduce((n,y)=>n+y.count,0),s.dated);
  assert.equal(s.years[2].days,138);
  assert.equal(s.years[2].revisit.days,1042);
  assert.match(s.years[2].revisit.first.quote,/互斥锁/);
  assert.equal(s.years[2].revisit.last.anchor,'m2');
  assert.equal(s.years[2].comparison.until,'12-08');
  for(const y of s.years) {
    assert.equal(y.depth.continuations+y.chats,y.count);
    assert.ok(y.depth.multi>=y.depth.ten && y.depth.returning<=y.depth.multi);
    assert.equal(y.radar.length,6);
    assert.deepEqual(y.radar.filter(r=>r.count).map(r=>[r.label,r.count]),y.signals);
    assert.ok(y.nightDays>0 && y.nightDays<=y.night && y.late.at.slice(11,13)<'05');
    for(const f of y.fragments) {
      assert.equal(f.count,new Map(y.domains).get(f.name));
      assert.ok(f.days<=f.count && f.first<=f.last && f.name!=='未确定');
    }
    assert.equal(y.calendar.reduce((a,b)=>a+b,0),y.count);
    for(const axis of [y.hours,y.domains,y.purposes,y.months]) assert.equal(axis.reduce((a,b)=>a+b[1],0),y.count);
  }
  assert.deepEqual(leaders([['未确定',4],['a',3],['b',3]]),['a','b']);
});
test('annual: unknowns, shared prefix, year boundary, leap day, empty and one message',()=>{
  const c=annualFixture()[0], nodes=Object.values(c.mapping);
  const set=(i,t)=>{nodes[i].message.create_time=t ? Date.parse(t)/1000 : null;};
  set(0,'2023-12-31T16:30:00Z'); set(2,'2024-02-29T08:00:00Z');
  assert.equal(stats([c]).years[0].calendar.length,60);
  assert.equal(stats([c,{...c,id:'copy'}]).dated,2);
  assert.equal(stats([c],'UTC').years.length,2);
  set(0,null);
  const s=stats([c]);
  assert.equal(s.unknownTime,1);
  assert.equal(s.years[0].count,1);
  assert.equal(s.years[0].late,null);
  assert.equal(s.years[0].depth.continuations,0);
  assert.deepEqual(s.years[0].badges,[]);
  set(2,null);
  assert.deepEqual(stats([c]).years,[]);
  assert.equal(stats([]).dated,0);
});
