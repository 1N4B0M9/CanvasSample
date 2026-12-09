export const RECOMMENDATION_FEEDBACK_QUESTION_SET_VERSION = 'v3';
export const RECOMMENDATION_FEEDBACK_TITLE =
	'We made a plan for your goal, "{goal}." We want to know what you thought of it.';

export const RECOMMENDATION_FEEDBACK_QUESTIONS = [
	{
		id: 'prior_knowledge',
		type: 'single_choice',
		prompt: 'Did you know about this before today?',
		options: [
			{ code: 'knew_all', label: 'Yes, I knew all of it' },
			{ code: 'knew_some', label: 'I knew some of it' },
			{ code: 'new', label: 'No, this is new to me' },
		],
	},
	{
		id: 'certainty',
		type: 'single_choice',
		prompt: 'How sure are you that this is correct?',
		options: [
			{ code: 'not_sure', label: 'Not at all sure' },
			{ code: 'a_little_sure', label: 'A little sure' },
			{ code: 'somewhat_sure', label: 'Somewhat sure' },
			{ code: 'very_sure', label: 'Very sure' },
		],
	},
	{
		id: 'certainty_reasons',
		type: 'multiple_choice',
		prompt: 'Why do you feel that way?',
		helperText: 'Pick all that apply',
		options: [
			{ code: 'already_knew', label: 'I already knew about this' },
			{ code: 'someone_told_me', label: 'Someone told me the same thing' },
			{ code: 'sounds_right', label: 'It sounds right' },
			{ code: 'shows_source', label: 'It shows where it came from' },
			{ code: 'cant_tell', label: "I can't tell" },
			{ code: 'other', label: 'Other', freeText: true },
		],
	},
	{
		id: 'verification_effort',
		type: 'single_choice',
		prompt: 'How hard would it be to find out if this works for you?',
		options: [
			{ code: 'easy', label: 'Easy' },
			{ code: 'some_effort', label: 'Some effort' },
			{ code: 'hard', label: 'Hard' },
			{ code: 'too_hard_now', label: 'Too hard right now' },
			{ code: 'must_apply', label: "I'd have to apply to find out" },
			{ code: 'dont_know_how', label: "I don't know how" },
		],
	},
	{
		id: 'intent_to_try',
		type: 'single_choice',
		prompt: 'Will you try this?',
		options: [
			{ code: 'yes', label: 'Yes' },
			{ code: 'maybe', label: 'Maybe' },
			{ code: 'no', label: 'No' },
		],
	},
];

export const RECOMMENDATION_FEEDBACK_QUESTION_IDS = RECOMMENDATION_FEEDBACK_QUESTIONS.map(
	(question) => question.id,
);
