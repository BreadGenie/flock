# Allow local lease-expiry takeover after five seconds

On the same host, retire an expired assignment and insert its replacement under the same Control transaction at old lease expiry plus five seconds, refusing replacement before then and refusing renewal of the retired generation. The margin covers assumed local clock and scheduler uncertainty on top of the conservative request-start deadline. Remote uncertainty and VM restore still require independent fencing proof.
