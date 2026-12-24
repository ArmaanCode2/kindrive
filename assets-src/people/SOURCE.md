# Characters

Jett, Neon, Iso, Sage and Gekko are people from Valorant, a game by Riot Games. The models here are a fan's own, for a game among friends: sculpted from
nothing in `tools/models/people/<id>.mjs` (balls, rods and locks of hair that melt into each other) after what the characters look like. No file, texture, sound,
sign or emblem comes from Valorant. Riot Games did not make, approve or pay for any of it, and owns the characters.

`node tools/models/bakePerson.mjs <id>` turns a character into `src/render/people/<id>.ts`; the small portraits in `src/ui/portraits` are pictures of these models.

To take them out: `CHARACTERS_ON = false` in `src/game/characters.ts`. Everybody is then the driver again, and nothing of the characters is loaded.
