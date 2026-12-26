# Indicators of the cars that are still on branches

The list `INDICATORS` in `src/render/indicators.ts` goes by the car's name as text, so the entries `nano` and `ferrari` are in it already (`wrangler` too, checked on the car in `main`). Nothing has to be pasted. The tests go through `CAR_IDS`: they check an entry as soon as its car joins.

When a car joins:

1. Conflict in `src/render/playerModels.ts`: `SHINE` has the type `Partial<Record<CarId, Partial<LampPlaces>>>` and gives only `head` and `tail`. Drop `headSide` and `tailSide` of the new car; the list gives them.
2. If the model moved since, the test "are seen from where one sees the lamp" or "lie on the bodywork" fails and names the lamp. Correct its points in the list (across, up, across, up, depth; metres, the car's left).
3. Look at it: `BASE=http://127.0.0.1:5173 CARS=nano VIEWS=front,rear,side node temp/tools/cars/indicators.mjs nano`.

| Car | Front | Rear | Side | Sure? |
|---|---|---|---|---|
| nano | amber top of the headlamp | upper clear chamber, amber | drop on the wing | yes |
| ferrari | white strip of the headlamp turns amber | outer part of the red strip turns amber | none | a guess |
