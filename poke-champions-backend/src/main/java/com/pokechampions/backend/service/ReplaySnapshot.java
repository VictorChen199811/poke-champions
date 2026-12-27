package com.pokechampions.backend.service;

import tools.jackson.databind.JsonNode;
import java.util.HashSet;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Validate the public trace and optional owner-only reconstruction inputs separately. */
final class ReplaySnapshot {
    private ReplaySnapshot() {}

    private static final Set<String> STATUS = Set.of("", "poison","toxic","burn","sleep","freeze","paralyze");
    private static final Set<String> REASONS = Set.of("", "support","missing","failed","flinch","fainted","noTarget",
            "priority","guard","immune","poison","toxic","burn","sleep","freeze","paralyze");
    private static final Set<String> EFFECTS = Set.of("cured","poison","toxic","burn","berry","drain","recoil","orb",
            "sand","rain","snow","grass","leftovers","sludge","poisonHeal");
    private static final Set<String> FIELDS = Set.of("sand","rain","snow","sun","grassy","electric","psychic","misty",
            "room","wind","reflect","lightScreen","auroraVeil");

    static void check(boolean ok) {
        if (!ok) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid replay");
    }

    private static void fields(JsonNode node, String... names) {
        check(node != null && node.isObject() && node.size() == names.length);
        for (String key : names) check(node.has(key));
    }

    private static void list(JsonNode node, int min, int max) {
        check(node.isArray() && node.size() >= min && node.size() <= max);
    }

    private static int number(JsonNode node, int min, int max) {
        check(node.isIntegralNumber() && node.canConvertToInt() && node.intValue() >= min && node.intValue() <= max);
        return node.intValue();
    }

    private static String text(JsonNode node, int max) {
        check(node.isString() && node.stringValue().length() <= max && node.stringValue().indexOf(0)<0);
        return node.stringValue();
    }

    private static void label(JsonNode item) {
        for (String k : new String[]{"displayName","chineseName","japaneseName"}) text(item.get(k),120);
    }

    static void validate(JsonNode replay) {
        if (replay!=null && replay.has("lab")) fields(replay,"v","roster","turns","lab");
        else fields(replay,"v","roster","turns");
        number(replay.get("v"),1,1);
        var roster = replay.get("roster");
        list(roster,4,8);
        int[] size = new int[2];
        for (var p : roster) {
            fields(p,"side","apiName","formId","nationalDexNumber","mega","hp","displayName","chineseName","japaneseName");
            label(p);
            check(text(p.get("apiName"),100).matches("[a-zA-Z0-9_-]+"));
            text(p.get("formId"),64);
            number(p.get("nationalDexNumber"),1,99999);
            number(p.get("hp"),1,9999);
            check(p.get("mega").isBoolean());
            check(++size[number(p.get("side"),0,1)] <= 4);
        }
        list(replay.get("turns"),1,200);
        JsonNode previous = null;
        for (var turn : replay.get("turns")) {
            fields(turn,"roll","start","ready","active","before","hp","status","alive","actions","effects","fields");
            number(turn.get("roll"),0,15);
            for (String key : new String[]{"start","ready","active","before","hp","status"}) list(turn.get(key),4,4);
            if (previous!=null) check(previous.equals(turn.get("start")));
            previous = turn.get("active");
            for (String key : new String[]{"start","ready","active"}) {
                var seen = new HashSet<Integer>();
                for (int i=0;i<4;i++) {
                    int id = number(turn.get(key).get(i),0,roster.size()-1);
                    check(seen.add(id) && roster.get(id).get("side").intValue() == i/2);
                }
            }
            for (int i=0;i<4;i++) {
                int max = roster.get(previous.get(i).intValue()).get("hp").intValue();
                number(turn.get("before").get(i),0,max);
                number(turn.get("hp").get(i),0,max);
                check(STATUS.contains(text(turn.get("status").get(i),16)));
            }
            list(turn.get("alive"),2,2);
            for (int k=0;k<2;k++) number(turn.get("alive").get(k),0,size[k]);
            list(turn.get("actions"),0,4);
            for (var a : turn.get("actions")) {
                fields(a,"i","move","suggested","speed","reason","hits");
                number(a.get("i"),0,3);
                check(a.get("suggested").isBoolean());
                number(a.get("speed"),0,9999);
                fields(a.get("move"),"displayName","chineseName","japaneseName");
                label(a.get("move"));
                check(REASONS.contains(text(a.get("reason"),20)));
                list(a.get("hits"),0,3);
                for (var hit : a.get("hits")) {
                    fields(hit,"j","damage","reason","ko");
                    number(hit.get("j"),0,3);
                    number(hit.get("damage"),0,9999);
                    check(REASONS.contains(text(hit.get("reason"),20)) && hit.get("ko").isBoolean());
                }
            }
            list(turn.get("effects"),0,80);
            for (var e : turn.get("effects")) {
                fields(e,"i","key","amount","end");
                number(e.get("i"),0,3);
                number(e.get("amount"),-9999,9999);
                check(EFFECTS.contains(text(e.get("key"),32)) && e.get("end").isBoolean());
            }
            list(turn.get("fields"),0,16);
            for (var f : turn.get("fields")) {
                fields(f,"key","side","left");
                number(f.get("side"),-1,1);
                number(f.get("left"),0,10);
                check(FIELDS.contains(text(f.get("key"),32)));
            }
        }
        if (replay.has("lab")) workshop(replay.get("lab"),roster.size(),replay.get("turns").size());
    }

    private static void workshop(JsonNode lab, int size, int turns) {
        fields(lab,"v","rule","builds","steps","other","line","fork");
        number(lab.get("v"),1,1);
        check(Set.of("normal","room","wind").contains(text(lab.get("rule"),10)));
        int fork=number(lab.get("fork"),-1,turns-1);
        number(lab.get("line"),0,fork<0?0:1);
        var builds=lab.get("builds");
        list(builds,size,size);
        for (var b : builds) {
            fields(b,"base","points","types","ability","item","nature","source","moves");
            list(b.get("types"),1,2);
            for (var type : b.get("types")) check(text(type,16).matches("[a-z]+"));
            list(b.get("base"),6,6);
            list(b.get("points"),6,6);
            for (var value : b.get("base")) number(value,1,255);
            int total=0;
            for (var value : b.get("points")) total+=number(value,0,32);
            check(total<=66);
            for (String key : new String[]{"ability","item","nature","source"}) text(b.get(key),120);
            list(b.get("moves"),0,8);
            for (var m : b.get("moves")) {
                fields(m,"name","displayName","chineseName","japaneseName","suggested","type","category","power");
                label(m);
                text(m.get("name"),120);
                text(m.get("type"),20);
                text(m.get("category"),20);
                check(m.get("suggested").isBoolean());
                number(m.get("power"),0,9999);
            }
        }
        list(lab.get("steps"),turns,turns);
        list(lab.get("other"),fork<0?0:1,fork<0?0:200-fork);
        for (String route : new String[]{"steps","other"}) {
            for (var step : lab.get(route)) {
                fields(step,"roll","seats");
                check(Set.of(0,7,15).contains(number(step.get("roll"),0,15)));
                list(step.get("seats"),4,4);
                for (var seat : step.get("seats")) {
                    // replacement slot, status, paralysis stop, switch slot, move slug, target
                    list(seat,6,6);
                    for (int k : new int[]{0,3}) {
                        int slot=number(seat.get(k),-1,size-1);
                        check(slot==-1 || slot>=4);
                    }
                    check(STATUS.contains(text(seat.get(1),16)));
                    check(seat.get(2).isBoolean());
                    text(seat.get(4),120);
                    number(seat.get(5),-1,3);
                }
            }
        }
    }
}
