# Withdrawn: configurable simulcast enhancement-layer inactivity

Jetbridge restored upstream's 1,500 ms interval in `3.31.0-jetbridge.4`.
At 5 fps the 150 ms interval can expire between frames even while the sender
continues to publish. A 120-second Chromium run with the shorter interval
recorded 985 PLIs and 276 presentation gaps over 300 ms. Deliberate unpublish
already sends `producerClosed`, allowing the viewer SDK to cover the tile.
[Low-fps timing evidence](../low-fps-layers-evidence.md)
