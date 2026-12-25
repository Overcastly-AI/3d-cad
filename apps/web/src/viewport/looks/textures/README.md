# Look textures

Five photo textures, 757 kB in all, bundled with the app and loaded only when a
look on screen needs one. All are from [Poly Haven](https://polyhaven.com),
which releases every asset under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain).

| File            | Poly Haven asset        | Real size of a tile |
| --------------- | ----------------------- | ------------------- |
| `softwood.webp` | `coated_pine`           | 740 mm              |
| `oak.webp`      | `white_oak_veneer`      | 500 mm              |
| `plywood.webp`  | `plywood`               | 500 mm              |
| `osb.webp`      | `oriented_strand_board` | 2510 mm             |
| `concrete.webp` | `brushed_concrete`      | 2500 mm             |

Each file is the asset's 1K color map divided by its own average, in linear
light, halved (so mid gray, 0.5, means "the look's own color"), turned so the
grain runs left to right, and in gray except for OSB. One wood photo so serves
every species: the look's color in `packages/design/src/looks.json` does the
rest.
