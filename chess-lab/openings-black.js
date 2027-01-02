// The openings Black chooses. Same format as openings-white.js.
(function (root) {
    const list = (root.Openings = root.Openings || []);

    list.push({
        id: "sicilian", name: "Sicilian Defence", side: "b", eco: "B20–B99", moves: "e4 c5", marks: "c5d4",
        paint: { page: "#f49b63", dark: "#a63d2f", light: "#ffe0b8" },
        style: "Unbalance the game from move one",
        history: "Giulio Polerio wrote it down in the 1590s. It took until the 1900s to become the most popular answer to 1.e4, and it still is. Bobby Fischer and Garry Kasparov built their careers on the Najdorf, the version you learn here.",
        pros: ["You play to win, not just to equalize", "An extra center pawn once White takes on d4", "The open c-file gives you lasting queenside play"],
        cons: ["White often gets a dangerous attack", "Plenty of theory, and White has many sidelines", "You fall behind in development early on"],
        play: {
            idea: "Trade your c-pawn for White's d-pawn, then use the c-file and your extra center pawn.",
            line: `
                e4 | White takes the center. | e4
                c5 | Fight for d4 from the side, without copying White. | c5d4
                Nf3 | White prepares d4. | f3d4
                d6 | Cover e5 and open the c8 bishop. | d6e5
                d4 | White opens the game. | d4c5
                cxd4 | Trade a side pawn for a center pawn. You want this every time. | d4
                Nxd4 | White's knight is strong, but the c-file is yours. | c8c1
                Nf6 | Attack e4, so White has to spend a move on it. | f6e4
                Nc3 | White protects it. | c3e4
                a6 | The Najdorf. It keeps pieces off b5 and prepares …b5. | a6b5
                Be3 | The English Attack. White plans f3, Qd2 and a pawn storm. | e3
                e5 | Chase the knight and claim the center. | e5d4
                Nb3 | The knight steps back. | b3
                Be6 | Develop and watch d5, the square your last move gave up. | e6d5
                f3 | White supports e4 and prepares g4. | f3g4
                Be7 | Get ready to castle. | e7
                Qd2 | White clears the way to castle long. | d2
                O-O | You castle on the other side. Now it's a race. | g8
                O-O-O | White's king is on the c-file, facing your attack. | c1
                Nbd7 | Support f6 and c5. Your attack is …b5, …b4 and …Rc8. Don't wait; White is about to play g4. | b7b5 a8c8`,
            errors: [
                {
                    name: "Bringing the bishop to c4 on move two", from: "e4 c5",
                    idea: "A habit from 1…e5 games. Against the Sicilian the f7 square is easy to cover, and the bishop becomes a target.",
                    line: `
                        Bc4?! | It aims at f7 as if you had played 1…e5. | c4f7
                        e6 | Shut the diagonal and prepare …d5. | e6d5 e6f7
                        Nf3 | White develops. | f3
                        d5 | Hit the bishop and the center together. | d5c4 d5e4
                        exd5 | White trades. | d5
                        exd5 | The bishop has to move again. | d5c4
                        Bb5+ | White checks, to avoid simply retreating. | b5e8
                        Nc6 | Block. You have equal space and easy development, which is more than most Sicilians give you this early. | c6b5`,
                },
                {
                    name: "Kicking the knight in the Smith-Morra", from: "e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 e6 Bc4 Qc7 O-O Nf6 Qe2 Ng4",
                    idea: "White gave up a pawn with 2.d4 and 3.c3. Your queen and knight now both look at h2. This is the Siberian Trap.",
                    line: `
                        h3? | The natural way to chase the knight, and a losing one. | h3g4
                        Nd4! | Attack the queen and the f3 knight, which is the only guard of h2. | d4e2 d4f3
                        Nxd4 | If White takes… | d4
                        Qh2# | …it's mate. If White takes on g4 instead, you win the queen with …Nxe2+. | h2g1 g4h2`,
                },
            ],
        },
        against: {
            idea: "The Alapin: play c3 so that when you push d4, you can take back with a pawn. It avoids most Sicilian theory.",
            line: `
                e4 | Take the center. | e4
                c5 | The Sicilian. Black fights for d4. | c5d4
                c3 | The Alapin. You want pawns on both d4 and e4. | c3d4
                d5 | Black's most direct answer, now that c3 is taken and your knight can't use it. | d5e4
                exd5 | Take. | d5
                Qxd5 | The queen comes out, and you can't hit it with Nc3 yet. | d5
                d4 | Take your space anyway. | d4c5
                Nf6 | Black develops. | f6
                Nf3 | Protect d4. | f3d4
                e6 | Black opens the f8 bishop. | e6
                Bd3 | Develop toward the black king's future home. | d3h7
                Nc6 | More pressure on d4. | c6d4
                O-O | Castle early. | g1
                cxd4 | Black trades. | d4
                cxd4 | You have a lone pawn on d4. It controls e5 and c5 and gives your pieces room. | d4e5 d4c5
                Be7 | Black gets ready to castle. | e7
                Nc3 | The square is free at last. Gain time on the queen. | c3d5
                Qd8 | It goes home. | d8
                Re1 | Take the half-open file. | e1e7
                O-O | Now build the attack: Bg5, a3, and the queen to d3 behind the bishop, aiming at h7. Push d5 when it opens lines. | c1g5 d4d5`,
            errors: [
                {
                    name: "Missing the e5 break", from: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bc4",
                    idea: "If you play the main lines instead, this trap comes up a lot. It is named after the American master Magnus Smith.",
                    line: `
                        g6?! | Black heads for the Dragon at the wrong moment. 6…e6 is normal. | f7
                        Nxc6 | Trade first. | c6
                        bxc6 | Black takes back. | c6
                        e5! | Hit the knight. | e5f6
                        dxe5? | The losing move. Black had to move the knight. | d8d1
                        Bxf7+! | Pull the king away from the queen. | f7e8
                        Kxf7 | Forced, more or less. | f7
                        Qxd8 | The d-file is open and the queen has no protector. | d1d8`,
                },
                {
                    name: "Trading on f3 with the queen exposed", from: "e4 c5 c3 d5 exd5 Qxd5 d4 cxd4 cxd4 Nc6 Nf3 Bg4 Nc3",
                    idea: "In the Alapin, Black pins your knight and you attack the queen. Black should move her.",
                    line: `
                        Bxf3? | Black counts on you taking back on f3. | f3
                        Nxd5! | Take the queen instead. | d5
                        Bxd1 | Black takes yours. | d1
                        Nc7+ | The point: your knight isn't finished. | c7e8 c7a8
                        Kd7 | The king steps up to chase the knight. | d7c7
                        Nxa8 | You have won a rook, and the bishop on d1 still has to get away. | e1d1`,
                },
            ],
        },
    });

    list.push({
        id: "french", name: "French Defence", side: "b", eco: "C00–C19", moves: "e4 e6", marks: "e6d5",
        paint: { page: "#a8c3ee", dark: "#3d5fa8", light: "#ebf0fb" },
        style: "Build a wall, then hit the base",
        history: "It got its name in 1834, when a Paris team used it to beat London in a correspondence match. Mikhail Botvinnik and Viktor Korchnoi made it a lifelong weapon. Few openings have changed their basic plans so little.",
        pros: ["A tough, compact structure", "Clear targets: d4 first, then e5", "White's center can turn into a weakness"],
        cons: ["The c8 bishop is stuck behind its own pawns", "White gets more space, often on the kingside", "You can be squeezed if you wait"],
        play: {
            idea: "Let White build a pawn chain, then attack its base on d4 with everything.",
            line: `
                e4 | White takes the center. | e4
                e6 | Modest looking. You are preparing …d5. | e6d5
                d4 | White takes more. | d4
                d5 | Challenge e4. | d5e4
                e5 | The Advance. White gains space and fixes the pawns. | e5f6
                c5 | Attack the base of the chain. This is the key move of the whole opening. | c5d4
                c3 | White props it up. | c3d4
                Nc6 | A second attacker. | c6d4
                Nf3 | A second defender. | f3d4
                Qb6 | A third attacker, which also eyes b2. | b6d4 b6b2
                a3 | White prepares b4 to gain space and relieve the pressure. | a3b4
                Nh6 | Head for f5, where the knight will hit d4. | h6f5 f5d4
                b4 | White pushes. | b4c5
                cxd4 | Trade, so that d4 stays a target. | d4
                cxd4 | White takes back. | d4
                Nf5 | Now count: queen and both knights all hit d4. | f5d4 c6d4 b6d4
                Bb2 | White has to defend with a passive bishop. | b2d4
                Bd7 | Develop and prepare …Rc8. White is tied to d4, which is what you wanted. | a8c8`,
            errors: [
                {
                    name: "Meeting the queen with b3", from: "e4 e6 d4 d5 e5 c5 c3 Nc6 Be3 Qb6",
                    idea: "White defended d4 with the bishop and left b2 loose. Covering it with the pawn opens a diagonal to the king.",
                    line: `
                        b3? | It guards nothing that matters. | b4e1
                        cxd4 | Open the position. | d4
                        cxd4 | White should have taken with the bishop. | d4
                        Bb4+ | Use the diagonal. | b4e1
                        Bd2? | It blocks the check and drops d4. Stepping up with the king was ugly but necessary. | d4
                        Qxd4 | The queen attacks the rook on a1. | d4a1
                        Bxb4 | White takes a bishop. | b4
                        Qxa1 | You take the rook. You have won the exchange and a pawn, and White's king is stuck in the center. | a1b1`,
                },
                {
                    name: "Defending e4 with the bishop", from: "e4 e6 d4 d5",
                    idea: "3.Bd3 is the move most new players find. It lets you gain time for free.",
                    line: `
                        Bd3?! | It protects e4, but the bishop gets dragged into the open. | d3e4
                        dxe4 | Take. | e4
                        Bxe4 | The bishop has to recapture. | e4
                        Nf6 | Develop and attack it. | f6e4
                        Bf3 | It moves for the third time and takes the knight's best square. | f3
                        c5 | Hit the center while White sorts it out. You have already solved the opening. | c5d4`,
                },
            ],
        },
        against: {
            idea: "The Steinitz line: lock the center with e5, back it up with f4, and castle long for a kingside attack.",
            line: `
                e4 | Take the center. | e4
                e6 | The French. | e6d5
                d4 | Take the whole center. | d4
                d5 | Black attacks e4. | d5e4
                Nc3 | Defend it with a developing move. | c3e4
                Nf6 | Black attacks it again. | f6e4
                e5 | Gain space and kick the knight. | e5f6
                Nfd7 | It retreats, ready to help with …c5. | d7c5
                f4 | Support e5. Your chain is now hard to break. | f4e5
                c5 | Black hits the base. | c5d4
                Nf3 | Protect d4. | f3d4
                Nc6 | More pressure. | c6d4
                Be3 | More support. | e3d4
                cxd4 | Black opens the c-file. | d4
                Nxd4 | Your knight blocks the center. | d4
                Bc5 | Black pins down your pieces on d4. | c5d4
                Qd2 | Protect e3 and clear the back rank. | d2e3
                O-O | Black castles into the side where you have space. | g8
                O-O-O | Castle long. Your plan is a kingside pawn storm with h4, or a rook lift to h3. Black will come down the c-file, so be quick. | h2h4 h1h3`,
            errors: [
                {
                    name: "Taking d4 a move too early", from: "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 Bd3 cxd4 cxd4",
                    idea: "In the Advance, Black counts two attackers on d4 against one defender. There is a check they haven't counted.",
                    line: `
                        Nxd4? | Black needed 7…Bd7 first. | b5e8
                        Nxd4 | Take. | d4
                        Qxd4 | Black thinks a pawn has been won. | d4
                        Bb5+ | The bishop leaves with check and uncovers your queen. | b5e8 d1d4
                        Bd7 | Black has to block. | d7
                        Bxd7+ | Keep checking. | d7e8
                        Kxd7 | Forced. | d7
                        Qxd4 | The queen is yours. | d4`,
                },
                {
                    name: "Castling into the bishop sacrifice", from: "e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 Nf3 Bb4 Bd3",
                    idea: "The Greek Gift. Your e5 pawn keeps black knights off f6, your bishop sees h7 and your knight sees g5.",
                    line: `
                        O-O? | Black castles straight into it. 6…c5 was better. | d3h7
                        Bxh7+! | Give the bishop to open the king. | h7g8
                        Kxh7 | Black takes. | h7
                        Ng5+ | The knight arrives with check. The queen can't take it for free, because your c1 bishop guards it. | g5h7 c1g5
                        Kg8 | The king goes back. Stepping up to g6 loses to a queen check. | g8
                        Qh5 | Threatens mate on h7. | h5h7
                        Re8 | Black makes an exit on f8. | f8
                        Qxf7+ | Take the pawn that covers the way out. | f7g8
                        Kh8 | One square. | h8
                        Qh5+ | Back again. | h5h8
                        Kg8 | One square. | g8
                        Qh7+ | Now drive the king out. | h7g8
                        Kf8 | One square. | f8
                        Qh8+ | Keep going. | h8f8
                        Ke7 | The king walks into its own pieces. | e7
                        Qxg7# | Mate. The e5 pawn covers d6 and f6, and Black's own pieces fill the rest. | g7e7 e5d6 e5f6`,
                },
            ],
        },
    });

    list.push({
        id: "caro-kann", name: "Caro-Kann Defence", side: "b", eco: "B10–B19", moves: "e4 c6", marks: "c6d5",
        paint: { page: "#d9c6a3", dark: "#7a5c3e", light: "#f5ead3" },
        style: "Solid, with no bad bishop",
        history: "Named after Horatio Caro of Berlin and Marcus Kann of Vienna, who analyzed it in the 1880s. Kann beat Jacques Mieses with it in 24 moves in 1885. José Raúl Capablanca and Anatoly Karpov later made it the trademark of players who hate to lose.",
        pros: ["A very sturdy pawn structure", "The c8 bishop gets out before …e6", "Endgames tend to favor you"],
        cons: ["White gets more space", "…c6 takes the knight's natural square", "Winning can take a long time"],
        play: {
            idea: "Support …d5 with a pawn, get the light-squared bishop out, then close the door with …e6.",
            line: `
                e4 | White takes the center. | e4
                c6 | Prepare …d5 without locking in the c8 bishop. That is the whole idea. | c6d5
                d4 | White takes more. | d4
                d5 | Challenge e4. | d5e4
                Nc3 | White protects it. | c3e4
                dxe4 | Give up the center for easy development. | e4
                Nxe4 | White's knight is active. | e4
                Bf5 | The bishop comes out and attacks it. French players envy this move. | f5e4
                Ng3 | White hits back. | g3f5
                Bg6 | Stay on the diagonal. | g6c2
                h4 | White threatens h5 to trap the bishop. | h4h5
                h6 | Open an escape on h7. Don't forget this one. | h7
                Nf3 | White heads for e5. | f3e5
                Nd7 | Cover e5 before the knight gets there. | d7e5
                h5 | White takes space. | h5g6
                Bh7 | Tuck the bishop away. | h7
                Bd3 | White offers a trade to remove your best piece. | d3h7
                Bxd3 | Accept. You are slightly cramped, so trades help. | d3
                Qxd3 | White recaptures. | d3
                e6 | Everything fits. Play …Ngf6, …Be7 or …Qc7, castle, and break with …c5. The h5 pawn may become weak later. | g8f6 c6c5`,
            errors: [
                {
                    name: "Bringing the bishop to c4 on move two", from: "e4 c6",
                    idea: "White plays for a quick attack on f7. Your next move was going to be …d5 anyway.",
                    line: `
                        Bc4?! | The bishop stands right where your pawn is going to hit it. | c4f7
                        d5 | Gain time. | d5c4
                        exd5 | White trades. | d5
                        cxd5 | Take back and attack the bishop again. | d5c4
                        Bb3 | It retreats. | b3d5
                        Nf6 | You have the center and the move. It already feels like you are White. | f6e4`,
                },
                {
                    name: "Trading light-squared bishops in the Advance", from: "e4 c6 d4 d5 e5 Bf5",
                    idea: "White's pawns stand on dark squares, so the light-squared bishop is the good one. Giving it away makes your life easy.",
                    line: `
                        Bd3?! | White trades a good bishop to save time. | d3f5
                        Bxd3 | Gladly. | d3
                        Qxd3 | White takes back. | d3
                        e6 | Your structure is ideal, and the problem bishop is gone. | e6d5
                        Nf3 | White develops. | f3
                        Qa5+ | A check with a purpose. | a5e1 a5a6
                        c3 | White blocks. | c3
                        Qa6 | Offer the queens. If they come off, White has no attack and you own the light squares. Then play …c5. | a6d3 c6c5`,
                },
            ],
        },
        against: {
            idea: "The Short line of the Advance: take space with e5, develop calmly, and slowly squeeze.",
            line: `
                e4 | Take the center. | e4
                c6 | The Caro-Kann. Black prepares …d5. | c6d5
                d4 | Take all of it. | d4
                d5 | Black challenges. | d5e4
                e5 | Push past and gain space. | e5f6
                Bf5 | Black's bishop gets out first. | f5
                Nf3 | Develop simply. You don't need to chase the bishop yet. | f3
                e6 | Black completes the wall. | e6
                Be2 | Modest and flexible. | e2
                Nd7 | Black prepares …c5. | c6c5
                O-O | Castle before the center opens. | g1
                Ne7 | Black heads for g6 or c8, because f6 is taken away. | e7g6
                Nbd2 | Bring the knight around. | d2b3
                h6 | Black gives the bishop a retreat. | f5h7
                Nb3 | Hold back …c5 and eye a5. You have more space, so avoid trades and expand with a4 or c4. | b3c5 b3a5`,
            errors: [
                {
                    name: "Developing into a smothered mate", from: "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2",
                    idea: "Your queen looks clumsy on e2. It pins the e7 pawn to the king, and Black may not notice.",
                    line: `
                        Ngf6? | The most natural move on the board. 5…e6 or 5…Ndf6 was fine. | e2e7
                        Nd6# | The e7 pawn can't take, and the king has no room. | d6e8 e2e7`,
                },
                {
                    name: "Bishop to g6 in the Two Knights", from: "e4 c6 Nc3 d5 Nf3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Ne5",
                    idea: "You delayed d4, so your knight could jump straight to e5. Black's usual bishop plan goes wrong here.",
                    line: `
                        Bh7? | It saves the bishop and forgets f7. 7…Qd6 was better. | f7
                        Qf3! | Threatens mate on f7. | f3f7 e5f7
                        Nf6 | Black blocks the file. | f6
                        Qb3 | Switch: now f7 and b7 both hang. | b3f7 b3b7
                        e6 | Black saves the king. | e6
                        Qxb7 | Take the pawn and attack the rook. | b7a8
                        Nbd7 | Black protects the rook with the queen. | d8a8
                        Nxc6 | Take another pawn and hit the queen. Two pawns up, with more to come. | c6d8`,
                },
            ],
        },
    });

    list.push({
        id: "scandinavian", name: "Scandinavian Defence", side: "b", eco: "B01", moves: "e4 d5", marks: "d5e4",
        paint: { page: "#9fd6d8", dark: "#2f7f8c", light: "#e3f5f2" },
        style: "Challenge e4 immediately",
        history: "It appears in a game from Valencia around 1475, often called the first recorded game under modern rules. Bent Larsen beat world champion Anatoly Karpov with it in 1979, and Viswanathan Anand tried it in his 1995 title match against Garry Kasparov.",
        pros: ["You choose the opening on move one", "Very little to learn", "A solid Caro-Kann structure with free bishops"],
        cons: ["Your queen comes out early and loses time", "White gets a small lead in development", "You need to watch for discovered attacks on the queen"],
        play: {
            idea: "Take back with the queen, park her on a5, and set up a compact wall with …c6 and …e6.",
            line: `
                e4 | White takes the center. | e4
                d5 | Attack it on move one. | d5e4
                exd5 | White takes. | d5
                Qxd5 | Take back. Yes, with the queen. | d5
                Nc3 | White gains time by attacking her. | c3d5
                Qa5 | A safe square that pins the knight once the d-pawn moves. | a5c3
                d4 | White takes space. | d4
                Nf6 | Develop. | f6
                Nf3 | White develops. | f3e5
                c6 | An important move: it gives the queen a way home through c7 or d8. | a5d8
                Bc4 | White aims at f7. | c4f7
                Bf5 | Bishop out before …e6. | f5c2
                Bd2 | White lines up a discovered attack on your queen. | d2a5
                e6 | Close the diagonal and cover d5. | e6d5
                Qe2 | White prepares to castle long. | e2
                Bb4 | Put pressure on c3 and take the sting out of the knight moves. | b4c3
                O-O-O | White castles. | c1
                Nbd7 | Develop the last minor piece. You can castle either way, and …b5 is an idea against the white king. | d7b6 b7b5`,
            errors: [
                {
                    name: "Chasing the queen with b4", from: "e4 d5 exd5 Qxd5 Nc3 Qa5",
                    idea: "White wants to keep hitting the queen and offers a pawn for it. The pawn is good.",
                    line: `
                        b4?! | The Mieses Gambit. | b4a5
                        Qxb4 | Take it. | b4
                        Rb1 | White attacks again. | b1b4
                        Qd6 | The queen is safe in the center. | d6
                        Nf3 | White develops. | f3
                        Nf6 | You are a pawn up with no weaknesses. Play …a6 to keep knights out of b5, then develop. | a7a6`,
                },
                {
                    name: "Pushing past with e5", from: "e4 d5",
                    idea: "Many players don't want to trade and push instead. That gives you a better version of the French.",
                    line: `
                        e5?! | White gains space but leaves your center alone. | e5
                        c5 | Stop d4, or make White fight for it. | c5d4
                        d4 | White goes there anyway. | d4
                        Nc6 | Attack it. | c6d4
                        c3 | White supports it. | c3d4
                        Bf5 | A French Defence with your problem bishop already outside the chain. Next: …e6 and pressure on d4. | f5 e7e6`,
                },
            ],
        },
        against: {
            idea: "Gain time on the queen, develop naturally, and use the Bd2 and Nd5 trick.",
            line: `
                e4 | Take the center. | e4
                d5 | The Scandinavian. | d5e4
                exd5 | Take. | d5
                Qxd5 | The queen is out early. | d5
                Nc3 | Attack her while developing. | c3d5
                Qa5 | The usual square. | a5
                d4 | Take the center and open your bishops. | d4
                Nf6 | Black develops. | f6
                Nf3 | So do you. | f3e5
                Bf5 | Black gets the bishop out. | f5
                Bc4 | Point at f7 and d5. | c4f7
                e6 | Black blocks. | e6
                Bd2 | Quiet, with a threat: any knight move now uncovers an attack on the queen. | d2a5
                c6 | Black gives her an exit. | a5d8
                Nd5 | There it is. The knight jumps in and the bishop hits the queen. | d2a5 d5f6
                Qd8 | She retreats. | d8
                Nxf6+ | Trade off Black's best defender. | f6e8
                gxf6 | Black's pawns are broken. (If 9…Qxf6, play 10.Qe2 and castle long.) | f6
                Bb3 | Keep the bishop safe, then c3, Nh4 and castling. Black's king has no comfortable home. | f3h4 c2c3`,
            errors: [
                {
                    name: "Putting the queen on c6", from: "e4 d5 exd5 Qxd5 Nc3",
                    idea: "Black has to move the queen and has several safe squares. This isn't one of them.",
                    line: `
                        Qc6? | It looks active. | c6g2
                        Bb5! | The queen is pinned to the king. | b5c6 c6e8
                        Qxb5 | The best Black can do is take the bishop for her. | b5
                        Nxb5 | You have a queen for a bishop, and c7 is hanging too. | b5c7`,
                },
                {
                    name: "Holding the pin with Bh5", from: "e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 Bg4 h3",
                    idea: "With the black queen on a5, chasing the bishop works better than usual.",
                    line: `
                        Bh5?! | Black keeps the pin. 6…Bxf3 was safer. | h5d1
                        g4 | Break it. | g4h5
                        Bg6 | The only retreat. | g6
                        Ne5 | The knight eyes g6, and c4, where it would hit the queen. | e5g6 e5c4
                        e6 | Black makes room. | e6
                        Bg2 | Aim at b7 and take e4 away from the bishop. | g2b7 g2e4
                        c6 | Black closes the diagonal. | c6
                        h4 | Now h5 threatens to trap the bishop. Black has to weaken the kingside to save it. | h4h5 h5g6`,
                },
            ],
        },
    });

    list.push({
        id: "kings-indian", name: "King's Indian Defence", side: "b", eco: "E60–E99", moves: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6", marks: "g7d4",
        paint: { page: "#e59a9a", dark: "#8c2f45", light: "#fbe3d8" },
        style: "Give up the center, attack the king",
        history: "Giving White the whole center was thought reckless until the 1940s, when Isaac Boleslavsky and David Bronstein proved it could be attacked. Bobby Fischer and Garry Kasparov made it the most feared answer to 1.d4.",
        pros: ["A direct attack on the white king", "The same setup works against most 1.d4 systems", "Rich positions where the better player wins"],
        cons: ["White gets a lot of space", "If the attack fails, the queenside collapses", "Small timing mistakes are costly"],
        play: {
            idea: "Castle first, hit the center with …e5, and when White closes it, throw the f-pawn at the king.",
            line: `
                d4 | White takes the center. | d4
                Nf6 | Stop e4 for now. | f6e4
                c4 | White takes space. | c4d5
                g6 | Make a home for the bishop. | g6
                Nc3 | White prepares e4. | c3e4
                Bg7 | The bishop looks down the longest diagonal. | g7d4
                e4 | White takes everything. Let them. | e4
                d6 | Stop e5 and prepare your own strike. | d6e5
                Nf3 | White develops. | f3
                O-O | King first. Your break comes next. | g8
                Be2 | White prepares to castle. | e2
                e5 | The strike. You aren't losing a pawn here; see the errors below. | e5d4
                O-O | White castles. | g1
                Nc6 | Force a decision by attacking d4 again. | c6d4
                d5 | White closes the center and gains time. | d5c6
                Ne7 | The knight goes where the fight will be. | e7
                Ne1 | White heads for d3, to support c5. | e1d3
                Nd7 | Clear the way for your f-pawn. | f7f5
                f3 | White braces e4. | f3e4
                f5 | The attack begins. Follow with …f4, …g5 and …g4. White will push c5; the faster side wins. | f5f4 g6g5 g5g4`,
            errors: [
                {
                    name: "Winning the e5 pawn", from: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 dxe5 dxe5 Qxd8 Rxd8",
                    idea: "White trades queens and sees e5 undefended. Your g7 bishop is waiting behind it.",
                    line: `
                        Nxe5?! | White takes. | e5
                        Nxe4! | Take back and uncover the bishop against the e5 knight. | e4c3 g7e5
                        Nxf7? | White tries to get clever. Trading on e4 would have kept things level. | f7d8
                        Bxc3+ | Take with check first, so nothing of yours is lost. | c3e1
                        bxc3 | White has to respond. | c3
                        Kxf7 | And pick up the knight. You have an extra piece for a pawn. | f7`,
                },
                {
                    name: "Grabbing d6 in the Four Pawns Attack", from: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4 O-O Nf3 c5 dxc5 Qa5",
                    idea: "White can put a fourth pawn on f4. Hit back with …c5, and when White takes, play …Qa5 to pin the c3 knight.",
                    line: `
                        cxd6?! | White wins a second pawn and loses control of e4. 8.Bd3 was wiser. | d6
                        Nxe4! | The c3 knight is pinned, so this is safe, and c3 is now under triple attack. | e4c3 g7c3 a5c3
                        Qd5? | White offers queens to escape. | d5a5 d5e4
                        Bxc3+! | Decline. Check first. | c3e1
                        bxc3 | White takes. | c3
                        Qxc3+ | A fork of king and rook. | c3e1 c3a1
                        Ke2 | The king walks. | e2
                        Qxa1 | Take the rook. | a1
                        Qxe4 | White gets a knight back. | e4
                        Qxc1 | You take the bishop too. You are far ahead, and White's king is in the open. | c1`,
                },
            ],
        },
        against: {
            idea: "The Sämisch: build a wall with f3, castle long, and attack on the side where Black castled.",
            line: `
                d4 | Take the center. | d4
                Nf6 | Black stops e4. | f6e4
                c4 | Take space. | c4d5
                g6 | Black prepares the bishop. | g6
                Nc3 | Prepare e4. | c3e4
                Bg7 | The King's Indian bishop. | g7d4
                e4 | Take the full center. | e4
                d6 | Black waits to strike. | d6e5
                f3 | The Sämisch. It makes e4 unbreakable and keeps knights out of g4. | f3e4 f3g4
                O-O | Black castles, and now you know where to attack. | g8
                Be3 | Prepare Qd2. | e3h6
                e5 | Black strikes. | e5d4
                d5 | Close the center. With it locked, flank attacks work. | d5
                Nh5 | Black prepares …f5. | f7f5
                Qd2 | Line up with the bishop toward h6. | d2h6
                f5 | Black goes for it. | f5e4
                O-O-O | King to the other side. | c1
                Nd7 | Black develops. | d7
                Bd3 | Press on f5. Next: exf5, Nge2, and open the kingside with g4 when you can. | d3f5 g2g4`,
            errors: [
                {
                    name: "Playing e5 against the Averbakh", from: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Be2 O-O Bg5",
                    idea: "With your bishop on g5, Black's standard break is a mistake. 6…c5 or 6…h6 comes first.",
                    line: `
                        e5? | On autopilot. | e5d4
                        dxe5 | Open the file. | e5
                        dxe5 | Black takes back. | e5
                        Qxd8 | Trade queens to drag the rook to d8. | d8
                        Rxd8 | Now rook, knight and bishop are on one line. | g5f6 f6d8
                        Nd5! | Attack the pinned knight and c7 together. | d5f6 d5c7
                        Nxd5 | Black's best try. | d5
                        Bxd8 | You win a rook for a knight. | d8`,
                },
                {
                    name: "Playing e5 before castling", from: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3",
                    idea: "After castling, …e5 is the main move. One move earlier, it loses a pawn.",
                    line: `
                        e5? | Too soon. 5…O-O was correct. | e8
                        dxe5 | Take. | e5
                        dxe5 | Black takes back. | e5
                        Qxd8+ | This time it's check. | d8e8
                        Kxd8 | The king has to take, and can't castle any more. | d8
                        Nxe5 | The pawn drops, with an eye on f7. | e5f7
                        Nxe4 | Black tries the usual trick. | e4c3 g7e5
                        Nxf7+! | It fails, because you take f7 with check. | f7d8 f7h8
                        Ke8 | The king steps away. | e8f7
                        Nxe4 | Take the knight. | e4
                        Kxf7 | Black takes yours. You are a pawn up, and the black king is exposed. | f7`,
                },
            ],
        },
    });

    list.push({
        id: "slav", name: "Slav Defence", side: "b", eco: "D10–D19", moves: "d4 d5 c4 c6", marks: "c6d5",
        paint: { page: "#b9d37a", dark: "#5c7d2e", light: "#f1f6d9" },
        style: "Hold d5 and free the bishop",
        history: "Named for the Slavic masters who developed it, among them Alexander Alekhine and Semyon Alapin. It was a main battleground of the Alekhine and Max Euwe title matches in the 1930s, and again when Vladimir Kramnik played Veselin Topalov in 2006.",
        pros: ["Supports d5 and keeps the c8 bishop free", "You can take on c4 and make White work to get it back", "Among the most reliable answers to the Queen's Gambit"],
        cons: ["The Exchange Variation can be dull", "White usually has a little more space", "b7 is weak once the bishop leaves"],
        play: {
            idea: "Guard d5 with the c-pawn, take on c4 at the right moment, and bring the bishop to f5.",
            line: `
                d4 | White takes the center. | d4
                d5 | Match it. | d5
                c4 | The Queen's Gambit. | c4d5
                c6 | Guard d5 and leave the c8 bishop's diagonal open. | c6d5 c8f5
                Nf3 | White develops. | f3
                Nf6 | So do you. | f6
                Nc3 | White adds pressure on d5. | c3d5
                dxc4 | Now take. You threaten to keep the pawn with …b5. | c4 b7b5
                a4 | White stops that, at the cost of a hole on b4. | a4b5 b4
                Bf5 | The bishop comes out and covers e4. | f5e4
                e3 | White prepares to take the pawn back. | f1c4
                e6 | Open the other bishop. | f8b4
                Bxc4 | The pawn is recovered. | c4
                Bb4 | Use the hole that a4 left. | b4c3
                O-O | White castles. | g1
                O-O | So do you. | g8
                Qe2 | White prepares e4. | e2e4
                Nbd7 | Develop and get ready. | d7
                e4 | White gets the center. | e4f5
                Bg6 | Step back and keep attacking e4. White has space; you have no weaknesses. Aim for …Bxc3 and …Nxe4, or …e5. | g6e4 b4c3`,
            errors: [
                {
                    name: "Letting you keep the pawn", from: "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4",
                    idea: "White should play 5.a4. Going straight for the pawn gives you time to protect it.",
                    line: `
                        e3?! | White plans Bxc4 and is one move late. | f1c4
                        b5 | Protect the pawn. | b5c4
                        a4 | White attacks the chain. | a4b5
                        b4 | Push past, and hit the knight. | b4c3
                        Nb1 | It goes all the way back. Going to a2 is no better. | b1
                        Ba6 | Hold on to c4. White has to spend more time getting it back. | a6c4`,
                },
                {
                    name: "Pinning with Bg5", from: "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4",
                    idea: "Another way to miss 5.a4. The bishop on g5 turns into a target.",
                    line: `
                        Bg5? | White develops and forgets the c4 pawn. | g5f6
                        b5 | Protect it. | b5c4
                        e4 | White builds the center. | e4
                        b4 | Kick the knight, which was guarding e4. | b4c3 c3e4
                        Na4 | The knight goes to the edge. | a4
                        Nxe4 | Take the center pawn and attack the bishop. | e4g5
                        Bxc4 | White gets one pawn back. | c4f7
                        Nxg5 | Win the bishop for the knight. | g5
                        Nxg5 | White recaptures. | g5f7
                        e6 | Cover f7 and uncover your queen on the g5 knight. You are a pawn up with the two bishops. | e6f7 d8g5`,
                },
            ],
        },
        against: {
            idea: "Develop quietly with e3, then trade a knight for the bishop Black is so proud of.",
            line: `
                d4 | Take the center. | d4
                d5 | Black matches it. | d5
                c4 | The Queen's Gambit. | c4d5
                c6 | The Slav. | c6d5
                Nf3 | Develop. | f3e5
                Nf6 | Black develops. | f6
                e3 | The quiet system. It protects c4, so there is no pawn to chase. | f1c4
                Bf5 | Black gets the bishop out. | f5
                Nc3 | Press d5. | c3d5
                e6 | Black supports it. | e6d5
                Nh4 | Go after the bishop. | h4f5
                Bg6 | It stays on the diagonal. | g6
                Nxg6 | Take it. You have the two bishops for the rest of the game. | g6
                hxg6 | Black gets a half-open h-file. | h8h1
                Bd3 | Develop and aim at g6. | d3g6
                Nbd7 | Black develops. | d7
                O-O | You are safe and slightly better. Prepare e4 to open the game for your bishops. | e3e4`,
            errors: [
                {
                    name: "Bringing the bishop out too soon", from: "d4 d5 c4 c6 Nf3",
                    idea: "Black's whole setup is about freeing this bishop, so it's tempting to rush. Then b7 and d5 need help at the same time.",
                    line: `
                        Bf5? | 3…Nf6 had to come first. | b7
                        cxd5 | Open the c-file and remove a defender. | d5
                        cxd5 | Black takes back. | d5
                        Qb3 | Two targets, b7 and d5. Black can't cover both comfortably. | b3b7 b3d5
                        Qb6 | Black protects b7 and offers a trade. | b6b7
                        Qxd5 | Take the other one. You are a pawn up. | d5`,
                },
                {
                    name: "Trying to keep the pawn after a4", from: "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4",
                    idea: "You have already stopped …b5. Some players do it anyway.",
                    line: `
                        b5? | It doesn't work with your knight on c3. | c3b5 a4b5
                        axb5 | Take. | b5
                        cxb5 | Black takes back. | b5
                        Nxb5 | The pawn has no protection. Now play e3 and Bxc4, and the whole queenside is yours. | b5 f1c4`,
                },
            ],
        },
    });
})(typeof window === "undefined" ? module.exports : window);
