import type { CharacterCategory } from "@/lib/types";

/**
 * Character Development's original reviewed cards (F09-T06, D28/D31).
 *
 * Secular by default, written so an English lesson can be built from them the
 * same way a Bible story is built from its card (character.ts, characterSlides.ts):
 * the model tells the scenario as written, nothing added; the reflection is
 * open and ungraded; vocabulary is scored like any other word list.
 *
 * One card per category to start (24-40 total is the provisional target the
 * spec names, not a hard acceptance line) - adding a second card to a
 * category some week is adding one object below, nothing else.
 */
export type CharacterCard = {
  id: string;
  category: CharacterCategory;
  title: string;
  /** The scenario, in order: the whole of what the model may tell. */
  scenario: string[];
  /** 3 to 5 words the lesson teaches, tied to the scenario. */
  vocabulary: { word: string; meaning: string }[];
  /** Open prompts about the scenario: never a "right" one, never scored. */
  reflection: string[];
  /** A short two-part exchange the tutor and learner can act out. */
  roleplay: { setup: string; lines: { who: string; line: string }[] };
  ages: { min: number; max: number };
};

export const CHARACTER_CARDS: CharacterCard[] = [
  {
    id: "empathy-new-kid",
    category: "empathy",
    title: "The New Student",
    scenario: [
      "A new student joins the class. She does not know anyone and sits alone at lunch.",
      "Mia notices her and remembers how it felt to be new last year.",
      "Mia walks over, sits down, and asks the new student her name.",
      "They talk about their favourite games, and the new student smiles for the first time that day.",
    ],
    vocabulary: [
      { word: "notice", meaning: "to see and pay attention to something" },
      { word: "alone", meaning: "with no one else" },
      { word: "smile", meaning: "to show happiness with your face" },
      { word: "favourite", meaning: "liked the most" },
    ],
    reflection: [
      "How do you think the new student felt before Mia sat down?",
      "Has anyone ever been new to your class, your team, or your family?",
      "What is one small thing you could say to someone who looks alone?",
    ],
    roleplay: {
      setup: "One of you is new to the class. The other notices them sitting alone.",
      lines: [
        { who: "A", line: "Hi, can I sit here? I'm new." },
        { who: "B", line: "Sure! What's your name? I like your bag." },
      ],
    },
    ages: { min: 6, max: 12 },
  },
  {
    id: "honesty-broken-vase",
    category: "honesty",
    title: "The Broken Vase",
    scenario: [
      "Sam is playing ball inside and breaks his grandmother's favourite vase.",
      "No one saw it happen. Sam could hide the pieces and say nothing.",
      "Sam feels his heart beating fast, then decides to tell his grandmother himself.",
      "His grandmother is sad about the vase, but tells Sam she is proud he told the truth.",
    ],
    vocabulary: [
      { word: "break", meaning: "to make something come apart" },
      { word: "hide", meaning: "to put something where no one can see it" },
      { word: "truth", meaning: "what really happened" },
      { word: "proud", meaning: "happy about something someone did well" },
    ],
    reflection: [
      "Why do you think Sam's heart was beating fast?",
      "What do you think would have happened if Sam said nothing?",
      "Is it always easy to tell the truth? Why or why not?",
    ],
    roleplay: {
      setup: "One of you broke something by accident. The other is the person it belonged to.",
      lines: [
        { who: "A", line: "I need to tell you something. I broke your vase." },
        { who: "B", line: "Thank you for telling me. Let's clean it up together." },
      ],
    },
    ages: { min: 6, max: 14 },
  },
  {
    id: "responsibility-forgotten-plant",
    category: "responsibility",
    title: "The Forgotten Plant",
    scenario: [
      "Alex agrees to water his sister's plant every day while she is away.",
      "On the third day, Alex forgets and goes straight to playing video games.",
      "The next morning, Alex sees the plant's leaves are drooping and feels bad.",
      "Alex waters it right away and makes a note on his door so he does not forget again.",
    ],
    vocabulary: [
      { word: "agree", meaning: "to say yes to doing something" },
      { word: "forget", meaning: "to not remember something" },
      { word: "droop", meaning: "to hang down, like a tired plant" },
      { word: "remind", meaning: "to help someone remember" },
    ],
    reflection: [
      "What could Alex do to remember next time?",
      "Have you ever forgotten a job you agreed to do? What happened?",
      "Why is it hard to keep a promise when something more fun is happening?",
    ],
    roleplay: {
      setup: "One of you forgot a job you agreed to do. The other is checking on it.",
      lines: [
        { who: "A", line: "Did you water the plant today?" },
        { who: "B", line: "I forgot - I'll do it right now and set a reminder." },
      ],
    },
    ages: { min: 7, max: 14 },
  },
  {
    id: "resilience-the-wobbly-bike",
    category: "resilience",
    title: "The Wobbly Bike",
    scenario: [
      "Lily falls off her bike for the fifth time while learning to ride.",
      "Her knee hurts and she wants to leave the bike in the garage forever.",
      "Her father reminds her that everyone wobbles before they can ride smoothly.",
      "Lily gets back on, wobbles a little less, and rides to the end of the street.",
    ],
    vocabulary: [
      { word: "fall", meaning: "to come down suddenly, not on purpose" },
      { word: "wobble", meaning: "to move unsteadily from side to side" },
      { word: "remind", meaning: "to help someone remember" },
      { word: "smoothly", meaning: "without bumps or trouble" },
    ],
    reflection: [
      "What helped Lily try again instead of giving up?",
      "Tell about something that took you more than one try to learn.",
      "What could you say to a friend who wants to give up on something hard?",
    ],
    roleplay: {
      setup: "One of you is learning something hard and wants to quit. The other encourages them.",
      lines: [
        { who: "A", line: "I keep falling. I don't want to try again." },
        { who: "B", line: "Everyone wobbles at first. Want to try one more time together?" },
      ],
    },
    ages: { min: 6, max: 13 },
  },
  {
    id: "emotional-awareness-the-big-test",
    category: "emotional_awareness",
    title: "The Big Test",
    scenario: [
      "Noah has a big test tomorrow and feels his stomach tighten every time he thinks about it.",
      "He tells his teacher he feels nervous, and the teacher asks him to describe the feeling.",
      "Noah says it feels like butterflies flying around inside him.",
      "His teacher says that feeling is called being nervous, and that taking slow breaths can help.",
    ],
    vocabulary: [
      { word: "nervous", meaning: "worried about something that is coming" },
      { word: "stomach", meaning: "the part of your body where you feel hungry or worried" },
      { word: "describe", meaning: "to say what something is like" },
      { word: "breath", meaning: "the air you take in and let out" },
    ],
    reflection: [
      "What does feeling nervous feel like in your own body?",
      "What is something that helps you feel calmer before something big?",
      "Why do you think it helps to say a feeling out loud?",
    ],
    roleplay: {
      setup: "One of you feels nervous about something tomorrow. The other helps them name the feeling.",
      lines: [
        { who: "A", line: "My stomach feels tight. I have a big test tomorrow." },
        { who: "B", line: "That sounds like feeling nervous. Let's take three slow breaths." },
      ],
    },
    ages: { min: 7, max: 15 },
  },
  {
    id: "communication-the-group-project",
    category: "communication",
    title: "The Group Project",
    scenario: [
      "Four students must finish a poster together, but two of them want to do it their own way.",
      "Voices get louder until one student suggests everyone say their idea without being interrupted.",
      "Each person speaks for one minute while the others listen quietly.",
      "They pick the parts they like best from each idea and finish the poster together.",
    ],
    vocabulary: [
      { word: "interrupt", meaning: "to start talking before someone else finishes" },
      { word: "suggest", meaning: "to offer an idea for others to think about" },
      { word: "listen", meaning: "to pay attention to what someone is saying" },
      { word: "together", meaning: "with each other, as a group" },
    ],
    reflection: [
      "Why do you think taking turns to speak helped the group?",
      "What is hard about listening when you really want to share your own idea?",
      "Tell about a time working with others went well, or did not.",
    ],
    roleplay: {
      setup: "You disagree about how to do a group project. Take turns saying your idea without interrupting.",
      lines: [
        { who: "A", line: "Can I share my idea first, without being interrupted?" },
        { who: "B", line: "Of course - go ahead, I'll listen." },
      ],
    },
    ages: { min: 8, max: 15 },
  },
  {
    id: "gratitude-the-quiet-helper",
    category: "gratitude",
    title: "The Quiet Helper",
    scenario: [
      "Every morning, someone sweeps the leaves off the path before Ben walks to school.",
      "Ben never thought about who did it until one rainy day the path was clear and dry.",
      "He finds out it is his elderly neighbour, who does it before sunrise.",
      "Ben starts saying good morning and thank you to her every day after that.",
    ],
    vocabulary: [
      { word: "sweep", meaning: "to clean by brushing away dirt or leaves" },
      { word: "notice", meaning: "to see and pay attention to something" },
      { word: "elderly", meaning: "old, having lived many years" },
      { word: "grateful", meaning: "thankful for something someone did" },
    ],
    reflection: [
      "Who does something helpful for you that you do not always notice?",
      "How do you think Ben's neighbour felt when he started saying thank you?",
      "What is one small thing you could thank someone for this week?",
    ],
    roleplay: {
      setup: "One of you just noticed something kind someone quietly did. Thank them.",
      lines: [
        { who: "A", line: "I noticed you've been sweeping the path every morning. Thank you." },
        { who: "B", line: "Oh, you noticed! It's nothing, I'm happy to do it." },
      ],
    },
    ages: { min: 6, max: 13 },
  },
  {
    id: "decision-making-the-two-invitations",
    category: "decision_making",
    title: "The Two Invitations",
    scenario: [
      "Zoe is invited to a friend's birthday party and, for the same afternoon, a cousin's football game.",
      "She really wants to do both, but the party is across town at the same time.",
      "Zoe thinks about which friend would miss her more, and which she can see another day.",
      "She chooses the birthday party, and calls her cousin to say she will watch his next game instead.",
    ],
    vocabulary: [
      { word: "invite", meaning: "to ask someone to come to something" },
      { word: "choose", meaning: "to pick one thing instead of another" },
      { word: "instead", meaning: "in place of something else" },
      { word: "decide", meaning: "to make up your mind about something" },
    ],
    reflection: [
      "What did Zoe think about before she decided?",
      "Tell about a time you had to choose between two things you wanted to do.",
      "Is there always one right choice, or can two good choices both be okay?",
    ],
    roleplay: {
      setup: "One of you has two things to choose between. Talk it through together.",
      lines: [
        { who: "A", line: "I can't go to both. How do I decide?" },
        { who: "B", line: "Which one can you make up to the other person another day?" },
      ],
    },
    ages: { min: 8, max: 15 },
  },
];

export function cardsByCategory(category: CharacterCategory): CharacterCard[] {
  return CHARACTER_CARDS.filter((c) => c.category === category);
}
