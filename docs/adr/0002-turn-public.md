# Native TURN and public development profile

Run pinned stock coturn in user space with authenticated UDP allocations accessible over UDP, TCP and TLS, bounded quotas, and an explicit SFU peer address exception to the deny rules. The loopback exception is local-only and peer allow rules constrain IP but leave UDP ports unrestricted. The public synthetic demo uses a temporary HTTPS/WSS tunnel for signaling only, requires port-preserving NAT for relay traffic and independently trusted TURN TLS, and needs off-machine media testing to qualify external reachability.
