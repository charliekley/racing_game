/**
 * Item definitions shared by the simulation, the TV renderer and the phone.
 * Pure data (no DOM, no Three.js), so it can be imported anywhere.
 *
 * All names are original. Roles (for readers who know other kart games):
 *   dash     = speed boost (single use, or a triple pack with 3 charges)
 *   slick    = a peel dropped on the road (shown to players as "Peel"; the id stays `slick` so the
 *              network protocol and saved data keep working); spins out whoever drives over it,
 *              can be dragged behind you as a shield
 *   ricochet = straight bouncing projectile (forward or backward, bounces off walls)
 *   seeker   = homing projectile that chases the racer ahead of you
 *   nova     = temporary invincibility: faster, ignores grass, knocks others aside
 *   jumble   = ink spray: the (two) racers just AHEAD of you get their steering flipped for a few
 *              seconds and an ink splat over their screen (a rare comeback item: only karts well
 *              behind get it)
 *   storm    = lightning: a dark cloud shocks every racer AHEAD of you at once: they lose their item,
 *              spin out and shrink to a tiny size (slower, lighter, easy to bump). The furthest-back
 *              victim grows back first, the leader last (about ten seconds). Rare, back markers only.
 *   hunter   = first-place hunter: a winged, spiky orb that flies along the road (rail.ts) PAST everybody to the
 *              CURRENT LEADER, dives onto it and explodes: everyone within the blast spins out, the leader is
 *              thrown into the air as well. Rare, mid-pack and back only. Nova and Rocket are immune.
 *   decoy    = a fake item box, tinted RED, dropped on the road (or dragged behind as a shield, like the Peel):
 *              it spins out whoever touches it.
 *   cheers   = Sip Kart house rule only (never in the normal odds): everybody else takes a sip of their drink; their
 *              karts slow down and steer themselves meanwhile, so nobody crashes with a cup in their hand.
 *   rocket   = your kart becomes a rocket: driven automatically along the track at very high speed for
 *              a few seconds, invincible, knocking other karts aside. Only for karts far back.
 *
 * Triple packs are not separate ids: `dash`, `slick` (Peel) and `ricochet` come as `count: 3` (see HeldItem).
 *
 * The id list order is what travels over the network. New ids go at the END; `storm` and `rocket`
 * took over the slots of two retired items (index 6 and 7); `hunter` and `decoy` were appended after them.
 */
export const ITEM_IDS = ['dash', 'slick', 'ricochet', 'seeker', 'nova', 'jumble', 'storm', 'rocket', 'hunter', 'decoy', 'cheers'] as const;
export type ItemId = (typeof ITEM_IDS)[number];

export const ITEM_INFO: Record<ItemId, { name: string; blurb: string }> = {
  dash: { name: 'Dash', blurb: 'A burst of speed. Comes as a single or a pack of three.' },
  slick: { name: 'Peel', blurb: 'Banana-style peel: spins out whoever drives over it. Drag it behind you to block shots.' },
  ricochet: { name: 'Ricochet', blurb: 'Green bouncing shot. Hold BRAKE when firing to shoot backward. Comes as a single or a triple that orbits you as a shield.' },
  seeker: { name: 'Seeker', blurb: 'Homing shot that chases the racer ahead of you.' },
  nova: { name: 'Nova', blurb: 'Brief invincibility: faster, ignores grass, knocks rivals aside.' },
  jumble: { name: 'Jumble', blurb: 'Inks the two racers just ahead of you: their steering flips left/right for a few seconds.' },
  storm: { name: 'Storm', blurb: 'A dark cloud shocks everyone ahead of you: they drop their item, spin out and shrink.' },
  rocket: { name: 'Rocket', blurb: 'Turns your kart into a rocket: auto-driven at huge speed along the track, knocking rivals aside.' },
  hunter: { name: 'Hunter', blurb: 'Flies along the road past everyone, drops on the leader and explodes: all nearby karts spin out.' },
  decoy: { name: 'Decoy', blurb: 'A fake item box, tinted red. Drop it or drag it behind you: whoever touches it spins out.' },
  cheers: { name: 'Cheers', blurb: 'Sip Kart only: everybody else takes a sip while their kart trundles along by itself.' },
};

/**
 * What a player is carrying. `count` > 1 for the triple packs (Dash x3, Peel x3, Ricochet x3); `pack` is true for
 * a Peel / Ricochet that came from a triple (it keeps showing as a pack, orbiting / trailing the kart, while
 * charges are left, even when only one is left).
 */
export interface HeldItem {
  id: ItemId;
  count: number;
  pack?: boolean;
}

/** A moving or placed item object in the world (for the renderer). */
/** Things that exist in the world on their own. (The rocket and the storm are effects ON karts: see KartState.) */
export type ItemEntityKind = 'slick' | 'ricochet' | 'seeker' | 'decoy' | 'hunter';

export interface ItemEntity {
  /** Unique, stable id (use it to match meshes between frames). */
  uid: number;
  kind: ItemEntityKind;
  x: number;
  y: number;
  z: number;
  /** Direction of travel in radians (same convention as kart heading: 0 faces +Z). */
  heading: number;
  /** Player slot that created it. */
  owner: number;
  /** True while a Slick / Decoy is being dragged behind its owner (it follows the kart). */
  trailing: boolean;
  /** Place in the dragged line behind the kart (0 = nearest; Peel x3 drags up to three). */
  trailIndex?: number;
  /**
   * Ground tilt for things that lie on the road (the Peel): pitch is the nose-up/down angle and
   * roll the sideways tilt, in the object's own heading frame (same signs as a kart's body tilt).
   */
  pitch?: number;
  roll?: number;
}

/** A floating item box on the track. */
export interface ItemBox {
  x: number;
  y: number;
  z: number;
  /** Distance along the track (m). */
  s: number;
  /** False while waiting to respawn after being collected. */
  active: boolean;
  /** Seconds until it comes back. */
  respawn: number;
}

/** How long the item roulette spins before the item is revealed (s). */
export const ROULETTE_SECONDS = 1.6;
