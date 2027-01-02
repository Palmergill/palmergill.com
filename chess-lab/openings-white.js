// The openings White chooses. Every move and trap here was replayed for legality and checked with a chess engine.
// A line is one move per row: the move, what it is for, and (optional) squares "f7" or arrows "c4f7" to draw.
// "?" marks a mistake, "?!" a dubious move and "!" a strong one. An error's `from` is the position it happens in.
(function (root) {
    const list = (root.Openings = root.Openings || []);

    list.push({
        id: "italian", name: "Italian Game", side: "w", eco: "C50–C59", moves: "e4 e5 Nf3 Nc6 Bc4", marks: "c4f7",
        paint: { page: "#f2b58f", dark: "#c4603f", light: "#fbe4cc" },
        style: "Quick development, aimed at f7",
        history: "One of the oldest openings on record. It is in the Göttingen manuscript of the late 1400s, and Gioachino Greco filled his notebooks with its traps around 1620. It spent a century in the Ruy Lopez's shadow, then came back into top-level play in the 2010s.",
        pros: ["Every move follows basic principles: center, knights, bishop, castle", "The bishop eyes f7, the weakest square in Black's camp", "Plays well as a slow squeeze or as an all-out attack"],
        cons: ["Black can hit e4 at once with 3…Nf6", "The quiet lines need patience before anything happens", "The bishop can be chased by …Na5 or …d5"],
        play: {
            idea: "Develop fast, castle, then build up with c3 and d3 before striking in the center with d4.",
            line: `
                e4 | Take the center and open paths for the queen and the light-squared bishop. | e4
                e5 | Black claims an equal share of the center. | e5
                Nf3 | Develops a knight and attacks the e5 pawn, so Black has to respond. | f3e5
                Nc6 | Defends e5 with a developing move. | c6e5
                Bc4 | The Italian bishop. It points at f7, which only the black king defends. | c4f7
                Bc5 | Black mirrors you and points at f2. | c5f2
                c3 | Prepares d4, and gives the bishop a retreat on c2 if it gets chased. | c3d4
                Nf6 | Black develops and attacks e4. | f6e4
                d3 | Protects e4 and lets the c1 bishop out. You keep d4 for later, when it will hit harder. | d3e4
                d6 | Black protects e5 and frees the other bishop. | d6e5
                O-O | King to safety, rook toward the center. | g1
                O-O | Black does the same. | g8
                Re1 | The rook backs up e4, so a later d4 has support. | e1e4
                a6 | Makes a home on a7 for the bishop, in case you play b4 or d4. | a7
                a4 | Gains space on the queenside and stops …b5. | a4b5
                Ba7 | The bishop steps back before it can be attacked. | a7f2
                h3 | Keeps a black bishop or knight out of g4. | g4
                h6 | Black does the same with g5. | g5
                Nbd2 | The start of the classic tour: Nf1, then g3, then f5. Once the knight arrives, push d4 and attack the king. | d2f1 f1g3 g3f5`,
            errors: [
                {
                    name: "Taking back on d5 with the knight", from: "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5",
                    idea: "Black met 3…Nf6 4.Ng5 correctly with 4…d5. Now the obvious recapture walks into the Fried Liver Attack.",
                    line: `
                        Nxd5? | It wins the pawn back, but it leaves f7 covered by the king alone. 5…Na5 is the safe move. | f7
                        Nxf7! | Give up the knight to drag the king out. It forks the queen and rook, so Black has to take. | f7d8 f7h8
                        Kxf7 | The king is now in the open with no way to castle. | f7
                        Qf3+ | Check, and a second attacker on the d5 knight. | f3f7 f3d5
                        Ke6 | The only way to hang on to the knight is to walk the king into the center. | e6d5
                        Nc3 | A third attacker on the pinned knight. Follow with d4 and castling; Black rarely survives this in practice. | c3d5 c4d5`,
                },
                {
                    name: "Trusting the pin on f3", from: "e4 e5 Nf3 Nc6 Bc4 d6 Nc3 Bg4 h3",
                    idea: "You have asked the g4 bishop what it is doing. It should take the knight or go back to d7. Many players keep the pin instead.",
                    line: `
                        Bh5? | Black believes the knight can't move because your queen is behind it. | h5d1
                        Nxe5! | It moves anyway. If 6…Nxe5 7.Qxh5 Nxc4, then 8.Qb5+ wins the knight back and you are a pawn up. | e5f7 d1h5
                        Bxd1 | Greed: Black takes the queen. | d1
                        Bxf7+ | The king has one square. | f7e8
                        Ke7 | Forced. | e7
                        Nd5# | Legal's Mate. Three minor pieces cover every square around the king. | d5e7 d5f6 e5d7 f7e8`,
                },
            ],
        },
        against: {
            idea: "Attack e4 at once with the knight. If White lunges at f7, give up a pawn and take over the initiative.",
            line: `
                e4 | White takes the center. | e4
                e5 | Take your share of it. | e5
                Nf3 | White attacks e5. | f3e5
                Nc6 | Defend it while developing. | c6e5
                Bc4 | The Italian. White's bishop looks at f7. | c4f7
                Nf6 | The Two Knights Defence. You attack e4 instead of copying White. | f6e4
                Ng5 | The critical test: bishop and knight both hit f7. | g5f7 c4f7
                d5 | Cut the bishop's diagonal and open your own pieces. This is the move to remember. | d5c4
                exd5 | White wins a pawn. | d5
                Na5 | Chase the bishop. Taking on d5 with the knight would allow Nxf7 and the Fried Liver. | a5c4
                Bb5+ | White saves the bishop with check. | b5e8
                c6 | Block the check and attack the bishop and the d5 pawn. | c6b5 c6d5
                dxc6 | White takes another pawn. | c6
                bxc6 | Recapture with a second hit on the bishop. You are one pawn down and well ahead in development. | c6b5
                Be2 | The bishop retreats. | e2
                h6 | Now kick the knight. White's pieces keep moving backward. | h6g5
                Nf3 | Back again. | f3
                e4 | Push it a third time. | e4f3
                Ne5 | The knight finds a square, but an exposed one. | e5
                Bd6 | Develop and attack it. You have fast pieces, open lines and the initiative for the pawn. | d6e5`,
            errors: [
                {
                    name: "Jumping to g5 while your queen watches", from: "e4 e5 Nf3 Nc6 Bc4 Bc5",
                    idea: "After 3…Bc5 some players try Ng5 anyway, hoping for the same attack on f7. They forget the diagonal from d8 is open.",
                    line: `
                        Ng5? | It eyes f7, but nothing protects the knight. | g5f7
                        Qxg5 | Just take it. | d8g5
                        d4 | White uncovers the c1 bishop and hits your queen and bishop together. Stay calm. | c1g5 d4c5
                        Qxg2 | Move the queen with a gain: it takes a pawn and attacks the rook. | g2h1
                        Rf1 | The rook sidesteps. | f1
                        Bxd4 | Take the last loose pawn. You are a knight and two pawns up. | d4f2`,
                },
                {
                    name: "Sacrificing on f7 too early", from: "e4 e5 Nf3 Nc6 Bc4 Bc5",
                    idea: "The Jerome Gambit throws two pieces at your king before White has anything to back them up. Know the defence and you are simply ahead.",
                    line: `
                        Bxf7+? | A piece for a pawn and a scary-looking king. | f7e8
                        Kxf7 | Take it. | f7
                        Nxe5+ | A second piece, to keep the checks coming. | e5f7
                        Nxe5 | Take that too. | e5
                        Qh5+ | The queen attacks your king and the e5 knight. | h5f7 h5e5
                        Ng6 | Block with the knight. You hand back the bishop, but the attack is over. | g6
                        Qd5+ | White goes after the bishop on c5. | d5f7 d5c5
                        Kf8 | Step off the diagonal. | f8
                        Qxc5+ | White gets one piece back. | c5f8
                        d6 | Block the check and hit the queen. You have an extra knight for two pawns, and nothing is attacking you. | d6c5`,
                },
            ],
        },
    });

    list.push({
        id: "ruy-lopez", name: "Ruy Lopez", side: "w", eco: "C60–C99", moves: "e4 e5 Nf3 Nc6 Bb5", marks: "b5c6 c6e5",
        paint: { page: "#f3c95d", dark: "#b8433a", light: "#fbe7bd" },
        style: "Slow pressure on the center",
        history: "Named after Ruy López de Segura, a Spanish priest who analyzed it in his 1561 book. It became the main road of 1.e4 e5 in the 1800s and still is. In 2000 Vladimir Kramnik used its Berlin Defence to take the world title from Garry Kasparov.",
        pros: ["Lasting pressure on e5 and the center", "Teaches plans that carry over to many other positions", "White keeps the initiative well into the middlegame"],
        cons: ["A lot of theory, with many good replies for Black", "The attack builds slowly", "The bishop can be trapped by …b5 and …c4 if you are careless"],
        play: {
            idea: "Press the knight that guards e5, castle, keep the bishop safe, and build the big center with c3 and d4.",
            line: `
                e4 | Take the center. | e4
                e5 | Black matches it. | e5
                Nf3 | Attack e5. | f3e5
                Nc6 | Black defends it. | c6e5
                Bb5 | The Ruy Lopez. Instead of looking at f7, the bishop leans on the knight that holds e5. | b5c6
                a6 | The main reply: Black asks the bishop to decide. | a6b5
                Ba4 | Keep the pressure. Taking on c6 and then on e5 doesn't win a pawn, because …Qd4 wins it back. | a4c6
                Nf6 | Black attacks e4. | f6e4
                O-O | Castle and leave e4 for now. If Black takes it, your rook gets the open e-file. | f1e1
                Be7 | Black closes the e-file and gets ready to castle. | e7
                Re1 | Protect e4. Now Bxc6 and Nxe5 is a real threat. | e1e4
                b5 | Black sees it and pushes the bishop off the diagonal. | b5a4
                Bb3 | The bishop lands on a strong diagonal toward f7. | b3f7
                d6 | Black protects e5 for good. | d6e5
                c3 | Prepares d4 and opens c2 as a shelter for the bishop. | c3d4
                O-O | Black castles. | g8
                h3 | Stops …Bg4, which would undermine d4. Next comes d4, then the knight tour Nbd2, f1 and g3. | g4 d2d4`,
            errors: [
                {
                    name: "Castling and forgetting e5", from: "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1",
                    idea: "Your rook has just protected e4, which changes what you can take. Black needs 6…b5 here.",
                    line: `
                        O-O? | Natural, but it misses the point of Re1. | e5
                        Bxc6 | Remove the defender of e5. | c6
                        dxc6 | Black takes back. | c6
                        Nxe5 | The pawn is yours. | e5
                        Qd4 | The usual trick: the queen forks the knight and e4. | d4e5 d4e4
                        Nf3! | Step back and hit the queen. The rook guards e4. | f3d4 e1e4
                        Qxe4? | If Black takes anyway… | e4
                        Rxe4 | …the rook takes the queen. That is why castling and Re1 came first. | e1e4`,
                },
                {
                    name: "Grabbing the b5 bishop in the Berlin", from: "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 Re1 Nd6 Nxe5",
                    idea: "Black's knight attacks your bishop, and you ignored it. The king on e8 is the reason you could.",
                    line: `
                        Nxb5? | Black wins a bishop and opens the e-file onto the king. 6…Be7 was needed. | e1e8
                        Nxc6+ | A discovered check from the rook, while the knight attacks the queen. | e1e8 c6d8
                        Be7 | Black has to deal with the check. | e7
                        Nxd8 | Take the queen. | d8`,
                },
            ],
        },
        against: {
            idea: "The Berlin Defence: hit e4 straight away, give the pawn back, and reach a solid position with no weaknesses.",
            line: `
                e4 | White takes the center. | e4
                e5 | Match it. | e5
                Nf3 | White attacks e5. | f3e5
                Nc6 | Defend it. | c6e5
                Bb5 | The Ruy Lopez. | b5c6
                Nf6 | The Berlin. Attack e4 before White is settled. | f6e4
                O-O | White offers the pawn. | g1
                Nxe4 | Take it. You won't keep it, but White has to spend time getting it back. | e4
                Re1 | The most direct way. (5.d4 is the sharper move; 5…Nd6 is the answer there too.) | e1e4
                Nd6 | Retreat with an attack on the bishop. | d6b5
                Nxe5 | White takes the pawn back and sets a trap on the e-file. | e5c6 e1e8
                Be7 | Close the file first. Taking on b5 would lose your queen to Nxc6+. | e7
                Bf1 | The bishop goes home. | f1
                Nxe5 | Trade a pair of knights. | e5
                Rxe5 | White's rook is out early and can be a target. | e5
                O-O | Your king is safe and the material is level. | g8
                d4 | White takes some space. | d4
                Bf6 | Develop with tempo on the rook. | f6e5
                Re1 | It goes back. | e1
                Re8 | Contest the only open file. Next play …b6 and …Bb7, or …Nf5 to press d4. Black is rock solid. | e8e1`,
            errors: [
                {
                    name: "Taking back on d4 with the queen", from: "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4",
                    idea: "This is the Noah's Ark Trap. You have pawns on a6 and b5, and the b3 bishop is running out of squares.",
                    line: `
                        Qxd4? | It looks free. White should play 8.Bd5 or 8.c3. | d4
                        c5 | Hit the queen and start to close the net. | c5d4
                        Qd5 | White threatens the rook on a8 and mate on f7. | d5a8 d5f7
                        Be6 | Cover both with a developing move that hits the queen. | e6d5
                        Qc6+ | White tries a check. | c6e8
                        Bd7 | Block, and attack the queen again. | d7c6
                        Qd5 | Back with the same threats, but it is too late. | d5f7
                        c4 | The bishop has nowhere to go. You win it for a pawn. | c4b3`,
                },
                {
                    name: "Snatching e5", from: "e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Ne7",
                    idea: "You have moved the knight away from e5 on purpose. This is the Mortimer Trap.",
                    line: `
                        Nxe5? | The pawn looks abandoned. | e5
                        c6! | Attack the bishop. The queen now has a path to a5. | c6b5 d8a5
                        Bc4 | Wherever the bishop goes, the same thing happens. | c4f7
                        Qa5+ | Check, and the knight on e5 is on the same rank. | a5e1 a5e5
                        Nc3 | White blocks. | c3
                        Qxe5 | You have won a knight for a pawn. | e5`,
                },
            ],
        },
    });

    list.push({
        id: "scotch", name: "Scotch Game", side: "w", eco: "C44–C45", moves: "e4 e5 Nf3 Nc6 d4", marks: "d4e5",
        paint: { page: "#a9c7a0", dark: "#4d7a5c", light: "#eaf0d8" },
        style: "Open the center on move three",
        history: "It took its name from a correspondence match between Edinburgh and London that began in 1824. It fell out of fashion for most of the 1900s, until Garry Kasparov brought it back in his 1990 world title match against Anatoly Karpov.",
        pros: ["Opens the game at once, with free lines for your pieces", "Far less theory than the Ruy Lopez", "Clear plans: develop, castle, use the space"],
        cons: ["Releases the tension early, so Black gets free development", "The knight on d4 becomes a target", "Well-prepared opponents reach equality"],
        play: {
            idea: "Trade off Black's e5 pawn, keep a strong knight on d4, and develop around it.",
            line: `
                e4 | Take the center. | e4
                e5 | Black matches it. | e5
                Nf3 | Attack e5. | f3e5
                Nc6 | Black defends. | c6e5
                d4 | The Scotch. Challenge e5 immediately. | d4e5
                exd4 | Black should take; holding e5 costs a pawn or the right to castle. | d4
                Nxd4 | Your knight is in the middle, and your e-pawn has no rival. | d4
                Bc5 | Black attacks the knight. | c5d4
                Be3 | Protect it, and set a small trap: if the knight moves with a threat, c5 may hang. | e3d4 e3c5
                Qf6 | A second attacker on d4. | f6d4
                c3 | Support the knight with a pawn. | c3d4
                Nge7 | Black develops and keeps the queen's path clear. | e7
                Bc4 | Your last minor piece on the kingside comes out, aimed at f7. | c4f7
                O-O | Black castles. | g8
                O-O | So do you. | g1
                Bb6 | Black tucks the bishop away. You have more space; aim for f4 and a kingside advance, with Kh1 first if needed. | f2f4 f4f5`,
            errors: [
                {
                    name: "Developing while c5 hangs", from: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3",
                    idea: "Your e3 bishop is looking through the knight at c5. Black has to notice.",
                    line: `
                        Nf6? | A normal move at the wrong time. | c5
                        Nxc6! | The knight leaves with a threat on the queen and uncovers the e3 bishop. | c6d8 e3c5
                        bxc6 | Black saves the queen by taking. | c6
                        Bxc5 | And the bishop on c5 was never protected. You are a piece up. | c5`,
                },
                {
                    name: "Recapturing with the knight on d8", from: "e4 e5 Nf3 Nc6 d4 d6 dxe5 dxe5 Qxd8+",
                    idea: "Black tried to hold e5 with 3…d6. The queens are about to come off, and both ways of taking back hurt.",
                    line: `
                        Nxd8? | It keeps the right to castle, but this knight was the only piece guarding e5. 5…Kxd8 keeps the pawn and leaves the king in the center. | e5
                        Nxe5 | A clean extra pawn. | e5
                        Bd6 | Black attacks the knight. | d6e5
                        Nc4 | Step back and keep everything. Trade pieces and head for the endgame. | c4d6`,
                },
            ],
        },
        against: {
            idea: "Hit e4 with the knight, pin White's defender, and break with …d5 to open the game for your bishops.",
            line: `
                e4 | White takes the center. | e4
                e5 | Match it. | e5
                Nf3 | White attacks e5. | f3e5
                Nc6 | Defend. | c6e5
                d4 | The Scotch. | d4e5
                exd4 | Take. Trying to hold e5 only helps White. | d4
                Nxd4 | White's knight comes to the center. | d4
                Nf6 | Attack e4 at once. | f6e4
                Nc3 | White protects it. | c3e4
                Bb4 | Pin the defender, so e4 is hanging again. | b4e1
                Nxc6 | White trades first, because d4 was loose. | c6
                bxc6 | Take toward the center. This pawn will support …d5. | c6d5
                Bd3 | White protects e4. | d3e4
                d5 | The freeing move. White's center disappears. | d5e4
                exd5 | White takes. | d5
                cxd5 | You now have a healthy center pawn. | d5
                O-O | White castles. | g1
                O-O | So do you. | g8
                Bg5 | White pins your knight. | g5d8
                c6 | Support d5 and blunt the d3 bishop. The position is level, with easy moves ahead: …h6, …Re8 and …Bd6. | c6d5`,
            errors: [
                {
                    name: "Blocking the queen with Bd3", from: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4",
                    idea: "White needs to protect e4, and Bd3 seems to do it. Look at what was protecting d4.",
                    line: `
                        Bd3? | The bishop steps between the queen and the knight. 6.Nxc6 first was the right order. | d1d4
                        Nxd4 | The knight on d4 is free. | d4
                        O-O | White carries on a piece down. | g1
                        Bxc3 | Simplify. When you are ahead, trades help you. | c3
                        bxc3 | White attacks your knight. | c3d4
                        Ne6 | Back to safety with an extra knight. | e6`,
                },
                {
                    name: "Saving the knight and missing mate", from: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Nxc6 Qf6",
                    idea: "Another way to play: 4…Bc5. When White takes on c6, don't recapture at once. Threaten mate first.",
                    line: `
                        Nb4? | White is pleased to escape with an extra knight. 6.Qd2 or 6.Qf3 was necessary. | f2
                        Qxf2# | Queen and bishop meet on f2. | f2e1 c5f2`,
                },
            ],
        },
    });

    list.push({
        id: "vienna", name: "Vienna Game", side: "w", eco: "C25–C29", moves: "e4 e5 Nc3", marks: "f2f4",
        paint: { page: "#eab9c4", dark: "#8f4a5e", light: "#f9e6e3" },
        style: "A King's Gambit with better timing",
        history: "Worked out by players in Vienna in the mid-1800s, above all Carl Hamppe. Wilhelm Steinitz, who made his name in the city, used it too. It was treated as a sideline for a long time and has become a favorite of online players.",
        pros: ["Prepares f4 without leaving e4 loose", "Opponents often don't know the right answer", "Clear attacking plans down the f-file"],
        cons: ["Doesn't attack anything on move two, so Black has a free hand", "f4 loosens your own king", "3…d5 gives a prepared Black player an equal game"],
        play: {
            idea: "Protect e4 first, then push f4 and open the f-file for your rook.",
            line: `
                e4 | Take the center. | e4
                e5 | Black matches it. | e5
                Nc3 | The Vienna. It guards e4 and leaves the f-pawn free to move. | c3e4 c3d5
                Nf6 | The most common reply. | f6e4
                f4 | The Vienna Gambit. You attack e5, and Black can't ignore it. | f4e5
                d5 | The best answer: strike back in the center. | d5e4
                fxe5 | Take the pawn and hit the knight. | e5f6
                Nxe4 | The knight jumps into the center. | e4
                Nf3 | Develop, and stop any queen check on h4. | f3h4
                Be7 | Black prepares to castle. | e7
                d4 | Now you own the center. | d4e5
                O-O | Black castles. | g8
                Bd3 | Challenge the knight on e4. | d3e4
                f5 | Black props it up with a pawn. | f5e4
                exf6 | Take in passing, before the knight is secure. | f6
                Nxf6 | Black recaptures. | f6
                O-O | Your rook stands on a half-open file, and e5 is a fine square for the knight. Bring pieces toward the king: Bg5, Ne5, Qe1 and Qh4. | f3e5 f1f6`,
            errors: [
                {
                    name: "Accepting the gambit", from: "e4 e5 Nc3 Nf6 f4",
                    idea: "In the King's Gambit, taking on f4 is fine. Here the knight on f6 makes it awkward.",
                    line: `
                        exf4? | It wins a pawn and gives up the one that held back e5. | e4e5
                        e5 | Kick the knight. It has no good square. | e5f6
                        Ng8 | Back home. Black has made two knight moves and has nothing out. | g8
                        Nf3 | Develop and stop …Qh4+. | f3h4
                        d6 | Black attacks your center. | d6e5
                        d4 | Support it and open the c1 bishop toward f4. | c1f4
                        dxe5 | Black takes. | e5
                        Qe2! | Leave the pawn on e5 pinned to the king. You will win it back with a big lead in development. | e2e8`,
                },
                {
                    name: "Protecting e5 with the knight", from: "e4 e5 Nc3 Nf6 f4",
                    idea: "3…Nc6 looks like solid development. It lets your pawns roll.",
                    line: `
                        Nc6? | Black guards e5 and hopes you slow down. | c6e5
                        fxe5 | Take. | e5
                        Nxe5 | Black takes back. | e5
                        d4 | Hit the knight and build the center. | d4e5
                        Ng6 | It retreats. | g6
                        e5 | Now hit the other one. | e5f6
                        Ng8 | Back to where it started. | g8
                        Nf3 | You have two center pawns and two knights out. Black has one clumsy knight. Next: Bc4 and castle. | f1c4`,
                },
            ],
        },
        against: {
            idea: "Meet f4 with …d5. Then use the open diagonal to the white king to trade queens on good terms.",
            line: `
                e4 | White takes the center. | e4
                e5 | Match it. | e5
                Nc3 | The Vienna. White plans f4. | f2f4
                Nf6 | Develop and watch d5 and e4. | f6d5 f6e4
                f4 | The gambit arrives. | f4e5
                d5 | The move that matters. Never take on f4 here. | d5e4
                fxe5 | White takes and hits your knight. | e5f6
                Nxe4 | Jump into the center. | e4
                Qf3 | White attacks the knight with the queen. | f3e4
                Nc6 | Develop and ignore it. If 6.Nxe4, then 6…Nd4! hits the queen and c2. | c6d4
                Bb5 | White pins the knight to stop that. | b5e8
                Nxc3 | Trade off the attacked knight. | c3
                bxc3 | White recaptures. | c3
                Qh4+ | The point: f4 left this diagonal open. | h4e1
                g3 | White blocks. | g3h4
                Qe4+ | The queen comes to the center with another check, guarded by d5. | e4e1 e4f3
                Qxe4 | White has to trade. | e4
                dxe4 | The queens are off and the attack is gone. White's pawns on c2, c3 and e5 are targets for the rest of the game. | c8f5`,
            errors: [
                {
                    name: "Taking on e5 after 4.exd5", from: "e4 e5 Nc3 Nf6 f4 d5 exd5 Nxd5",
                    idea: "White took on d5 instead of e5, and now wants the e5 pawn as well. The h4 diagonal is still open.",
                    line: `
                        fxe5? | It wins a pawn and opens the king. | e1h4
                        Nxc3 | Trade first, so nothing can block on e2 or cover e4. | c3
                        bxc3 | White takes back. | c3
                        Qh4+ | Check on the open diagonal. | h4e1
                        g3? | It blocks the check and loses a rook. 7.Ke2 saves the rook, but strands the king in front of its own pieces. | g3
                        Qe4+ | A fork of king and rook. | e4e1 e4h1
                        Qe2 | White blocks. | e2
                        Qxh1 | Take the rook, then bring the queen home. | h1`,
                },
                {
                    name: "Checking on f7 after the fork trick", from: "e4 e5 Nc3 Nf6 Bc4 Nxe4",
                    idea: "Against 3.Bc4 you can take on e4, because 4.Nxe4 d5 forks knight and bishop. Some players take on f7 first to spoil your king.",
                    line: `
                        Bxf7+?! | White gives up a strong bishop to stop you castling. | f7e8
                        Kxf7 | Take it. | f7
                        Nxe4 | White wins the knight back, so material is level. | e4
                        d5 | But you get the whole center with tempo. | d5e4
                        Qf3+ | White checks. | f3f7
                        Kg8 | Step back. | g8
                        Ng5 | A trap: it threatens mate on f7. | f3f7 g5f7
                        Qd7! | Guard f7 and d5. Taking the knight would lose to Qxd5+ and mate. | d7f7 d7d5
                        Ne2 | White develops. | e2
                        h6 | Push the knight away. You have the two bishops and the center; play …Kh7 and bring the rook in. | h6g5`,
                },
            ],
        },
    });

    list.push({
        id: "queens-gambit", name: "Queen's Gambit", side: "w", eco: "D06–D69", moves: "d4 d5 c4", marks: "c4d5",
        paint: { page: "#c9b8e6", dark: "#6a55a3", light: "#efe8fa" },
        style: "Trade a wing pawn for the center",
        history: "Already in the Göttingen manuscript around 1490. It ruled the 1920s and 1930s: 32 of the 34 games in the 1927 title match between José Raúl Capablanca and Alexander Alekhine were Queen's Gambits. The 2020 Netflix series made the name famous again.",
        pros: ["Not a real gambit: Black can't safely keep the pawn", "A firm grip on the center with a safe king", "Long-term plans that are easy to understand"],
        cons: ["Black gets a sturdy position if they know it", "Fewer quick knockouts than 1.e4", "The dark-squared bishop needs to come out before e3"],
        play: {
            idea: "Press on d5, trade there at the right moment, then attack on the queenside with your b-pawn.",
            line: `
                d4 | Take the center with a pawn the queen already protects. | d1d4
                d5 | Black stops e4. | d5e4
                c4 | The Queen's Gambit. You offer a side pawn to pull d5 away. | c4d5
                e6 | Declined. Solid, but it shuts in the c8 bishop. | e6d5
                Nc3 | More pressure on d5. | c3d5
                Nf6 | Another defender. | f6d5
                cxd5 | The Exchange Variation. It settles the center and gives you a clear plan. | d5
                exd5 | Black takes back. | d5
                Bg5 | Pin the knight before you play e3 and lock the bishop in. | g5d8
                Be7 | Black breaks the pin. | e7
                e3 | Protect d4 and let the other bishop out. | e3d4
                O-O | Black castles. | g8
                Bd3 | The best diagonal, toward h7. | d3h7
                Nbd7 | Black supports f6. | d7f6
                Qc2 | Add to h7, and keep an eye on the c-file. | c2h7
                c6 | Black shores up d5. | c6d5
                Nf3 | Develop the last knight. | f3e5
                Re8 | Black takes the half-open file. | e8
                O-O | Everything is ready. Push b4 and b5 to break up the c6 and d5 pawns. This is called the minority attack. | b2b4 b4b5 b5c6`,
            errors: [
                {
                    name: "Trying to keep the c4 pawn", from: "d4 d5 c4 dxc4 e3",
                    idea: "Black took the gambit pawn, and you opened the way for your bishop. Black should give the pawn back.",
                    line: `
                        b5? | It holds c4 for a moment. | b5c4
                        a4 | Attack the base of the chain. | a4b5
                        c6 | Black props it up. | c6b5
                        axb5 | Trade. | b5
                        cxb5 | Black takes back, and the long diagonal is now open. | f3a8
                        Qf3! | The queen hits the rook on a8, and nothing can protect it properly. | f3a8
                        Nc6 | Black gives up the knight to save the rook. | c6
                        Qxc6+ | You are a knight up. | c6e8`,
                },
                {
                    name: "Defending d5 with the knight", from: "d4 d5 c4",
                    idea: "2…Nf6 is one of the most common replies from newer players. It lets you take the whole center.",
                    line: `
                        Nf6? | The knight can guard d5, but not hold it. | f6d5
                        cxd5 | Take at once. | d5
                        Nxd5 | Black's knight is now a target. | d5
                        e4 | Take the center and hit the knight. | e4d5
                        Nf6 | It moves again. | f6e4
                        Nc3 | Protect e4 while developing. | c3e4
                        e6 | Black gets going at last. | e6
                        Nf3 | You have two pawns side by side in the center and a move in hand. Develop, castle, then push. | d4d5 e4e5`,
                },
            ],
        },
        against: {
            idea: "Hold d5 with …e6, castle early, and free the shut-in bishop with …b6.",
            line: `
                d4 | White takes the center. | d4
                d5 | Stop e4. | d5e4
                c4 | The gambit. White wants you to let go of d5. | c4d5
                e6 | Decline. Your center stays put. | e6d5
                Nc3 | White adds pressure. | c3d5
                Nf6 | You add a defender. | f6d5
                Bg5 | White pins it. | g5d8
                Be7 | Break the pin. | e7
                e3 | White opens the other bishop. | e3
                O-O | Get your king safe early. | g8
                Nf3 | White develops. | f3
                h6 | Ask the bishop to choose. | h6g5
                Bh4 | It keeps the pin. | h4e7
                b6 | The Tartakower plan. Your problem bishop will come out on b7 or e6. | c8b7
                cxd5 | White clarifies the center before you get that far. | d5
                Nxd5 | Take with the knight to trade pieces. A cramped side likes trades. | d5e7
                Bxe7 | White agrees. | e7
                Qxe7 | Recapture and connect your back rank. | e7
                Nxd5 | Another trade. | d5
                exd5 | The c8 bishop is open at last. Play …Be6 and …c5 with a healthy, equal game. | c8e6 c7c5`,
            errors: [
                {
                    name: "Thinking the f6 knight is pinned", from: "d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5",
                    idea: "The Elephant Trap. With your knight on d7, d5 looks undefended, because the f6 knight is pinned to the queen.",
                    line: `
                        Nxd5? | White takes what looks like a free pawn. | d5
                        Nxd5! | Break the pin and let the queen go. | d5
                        Bxd8 | White takes her. | d8
                        Bb4+ | The queen comes straight back. White has one legal way to stop the check. | b4e1
                        Qd2 | Forced. | d2
                        Bxd2+ | Collect. | d2
                        Kxd2 | White recaptures. | d2
                        Kxd8 | Count it up: you have an extra knight for a pawn. | d8`,
                },
                {
                    name: "Hitting the d4 pawn too soon", from: "d4 d5 c4 e5 dxe5 d4",
                    idea: "This is the Albin Countergambit: you gave a pawn for a strong one on d4. White wants it gone at once. That runs into the Lasker Trap.",
                    line: `
                        e3?! | It invites trouble. 4.Nf3 is the calm move. | e3d4
                        Bb4+ | Check first. | b4e1
                        Bd2 | White blocks and attacks your bishop. | d2b4
                        dxe3! | Ignore the threat. | e3f2
                        Bxb4? | White grabs the bishop. Taking on e3 was the last chance to stay in the game. | b4
                        exf2+ | The pawn checks. If 7.Kxf2, then 7…Qxd1. | f2e1
                        Ke2 | The only other move. | e2
                        fxg1=N+! | Promote to a knight, because it gives check. A new queen would only be traded off. | g1e2
                        Rxg1 | White takes the knight. | g1
                        Bg4+ | A skewer. The king moves and the white queen falls. | g4e2 g4d1`,
                },
            ],
        },
    });

    list.push({
        id: "london", name: "London System", side: "w", eco: "D02", moves: "d4 d5 Bf4", marks: "f4c7",
        paint: { page: "#b3c4d1", dark: "#4f6d84", light: "#e8eef1" },
        style: "One setup against almost anything",
        history: "Named for the London tournament of 1922, where several masters used it. For decades it was known as a quiet club-player's choice. Gata Kamsky and then Magnus Carlsen showed that it has real teeth, and it is now one of the most played openings online.",
        pros: ["The same solid setup against most replies", "Little to memorize", "The dark-squared bishop gets out before e3"],
        cons: ["Gives Black an easy time if you play on autopilot", "b2 is weak once the bishop has left", "Early …c5 and …Qb6 need an accurate answer"],
        play: {
            idea: "Build the triangle on c3, d4 and e3, plant a knight on e5, and attack the king.",
            line: `
                d4 | Take the center. | d4
                d5 | Black does too. | d5
                Bf4 | The London bishop. It comes out before e3 closes the door. | f4c7
                Nf6 | Black develops. | f6
                e3 | Support d4 and open the f1 bishop. | e3d4
                c5 | Black challenges the center. | c5d4
                c3 | Complete the triangle. If Black takes on d4, you can take back with a pawn. | c3d4
                Nc6 | More pressure. | c6d4
                Nd2 | This knight watches e4 and leaves f3 free for the other one. | d2e4
                e6 | Black opens the f8 bishop and shuts in the other one. | e6
                Ngf3 | Cover e5, your key square. | f3e5
                Bd6 | Black offers to trade your best bishop. | d6f4
                Bg3 | Let Black do the trading. After …Bxg3, hxg3 opens the h-file for your rook. | g3 h1h7
                O-O | Black castles. | g8
                Bd3 | Aim at h7. | d3h7
                b6 | Black prepares …Bb7. | c8b7
                Ne5 | The outpost. It is hard to push this knight away. | e5
                Bb7 | Black completes development. | b7
                f4 | Cement the knight. Now bring the queen to f3 or h5 and go for the king. | f4e5 d1f3`,
            errors: [
                {
                    name: "Taking the e5 knight the wrong way", from: "d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3 b6 Ne5",
                    idea: "You have just reached the main setup. Black is annoyed by the knight and removes it with the wrong piece.",
                    line: `
                        Nxe5? | Black trades off the knight. | e5
                        dxe5 | The pawn forks the bishop and the knight. | e5d6 e5f6
                        Bxe5 | Black gets a pawn for the piece. | e5
                        Bxe5 | You have a whole bishop for it. | e5`,
                },
                {
                    name: "Taking the b2 pawn", from: "d4 d5 Bf4 c5 e3 Qb6 Nc3",
                    idea: "Black attacked b2. Instead of defending it, you developed and attacked d5.",
                    line: `
                        Qxb2? | The pawn is poisoned. 4…Nf6 or 4…e6 was sensible. | b2
                        Nxd5! | The knight threatens c7, where it forks king and rook. | d5c7 f4c7
                        e6 | Black attacks the knight, and misses the fork. | e6d5
                        Nc7+ | Check, and the rook on a8 is next. | c7e8 c7a8
                        Kd8 | The king moves and can no longer castle. | d8
                        Nxa8 | You are a rook up. If 7…Qc3+, calmly play 8.Ke2. | a8`,
                },
            ],
        },
        against: {
            idea: "Go for b2, the square the bishop left behind. Strike with …c5 and …Qb6 before White is comfortable.",
            line: `
                d4 | White takes the center. | d4
                d5 | So do you. | d5
                Bf4 | The London. The b2 pawn has lost its guard. | b2
                c5 | Hit the center at once. | c5d4
                e3 | White supports it. | e3d4
                Nc6 | Add pressure. | c6d4
                c3 | The triangle. | c3d4
                Nf6 | Develop, and protect d5. That will matter in a moment. | f6d5
                Nf3 | White develops. | f3
                Qb6 | Go for b2. | b6b2
                Qb3 | White offers a queen trade. | b3b6
                c4 | Decline with a gain of space. | c4b3
                Qc2 | The queen steps back. | c2
                Bf5 | Your bishop is offered for free, and it can't be taken. | f5c2
                Qc1 | White backs down. The queen is badly placed here. | c1
                e6 | Now close the chain, with the bishop already outside it. | e6d5
                Nbd2 | White develops. | d2
                h6 | Give the bishop a shelter on h7. Next retreat the queen and push …b5 and …b4. | f5h7 b7b5`,
            errors: [
                {
                    name: "Taking the f5 bishop", from: "d4 d5 Bf4 c5 e3 Nc6 c3 Nf6 Nf3 Qb6 Qb3 c4 Qc2 Bf5",
                    idea: "This is the key moment of the main line. The queen was the only thing guarding b2.",
                    line: `
                        Qxf5? | White takes the bishop. | f5
                        Qxb2 | You take on b2 and trap the rook in the corner. | b2a1 b2b1
                        Nbd2 | White saves the knight. | d2
                        Qxa1+ | Take the rook with check. | a1e1
                        Qb1 | White has to come back and block. | b1
                        Qxb1+ | Trade queens. | b1
                        Nxb1 | You are up a rook for a bishop. Next, …Nh5 chases the other bishop. | f6h5`,
                },
                {
                    name: "Leaving b2 to its fate", from: "d4 d5 Bf4 c5 e3 Nc6 Nf3 Qb6",
                    idea: "White skipped c3 and has to react to your queen. Developing on autopilot loses material.",
                    line: `
                        Bd3? | The standard London move, but not now. 5.Nc3 was best. | b2
                        c4 | Push the bishop back first, so it can't help. | c4d3
                        Be2 | It retreats. | e2
                        Qxb2 | Take the pawn. | b2a1
                        Nbd2 | White protects the rook. | d1a1
                        Nb4 | Go for c2 as well. | b4c2
                        O-O | White castles and hopes for activity. | g1
                        Nxc2 | Two pawns up, and your pieces are deep in White's position. | c2a1`,
                },
            ],
        },
    });
})(typeof window === "undefined" ? module.exports : window);
