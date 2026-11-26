# Separate processing control from media workers

Control owns processing admission, attempt identity and capacity, while the gateway owns track attachment, subscriber authorization and metering, and a separately deployed live-speech worker owns decoding and processing. Admit each scoped attempt before allocating media and terminate or rotate its resources at the attempt boundary. Count mono PCM handed to the caption server as monotone observations per attempt and leave other processing kinds separate.
