The English fixture uses eSpeak NG 1.52.0, voice en-us at 144 words per minute.
Original text written for this test:

> The morning train leaves the station at seven. Please bring a warm jacket and a bottle of water.

Synthesis options are `-v en-us -s 144 -w speech-raw.wav`. FFmpeg adds
500 ms of leading silence and 2.5 seconds of trailing silence with
`-af 'adelay=500,apad=pad_dur=2.5' -ar 16000 -ac 1 -c:a pcm_s16le`.
