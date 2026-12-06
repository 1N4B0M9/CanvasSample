export const RECOMMENDATION_FEEDBACK_QUESTION_SET_VERSION = 'v2';
export const RECOMMENDATION_FEEDBACK_TITLE =
	'We made a plan for your goal, "{goal}." We want to know what you thought of it.';

export const RECOMMENDATION_FEEDBACK_QUESTIONS = [
	{
		id: 'prior_recommendations',
		type: 'written',
		prompt: 'Have you seen recommendations like these before? If not, what seemed new to you?',
	},
	{
		id: 'confidence',
		type: 'rating',
		prompt: 'How confident do you feel that this will be helpful?',
		minLabel: 'Not at all confident',
		maxLabel: 'Very confident',
		min: 1,
		max: 5,
	},
	{
		id: 'evaluation',
		type: 'written',
		prompt: 'How will you evaluate the impact of these recommendations?',
	},
	{
		id: 'other_recommendations',
		type: 'written',
		prompt: 'What other recommendations would help you with this goal?',
	},
];

export const RECOMMENDATION_FEEDBACK_QUESTION_IDS = RECOMMENDATION_FEEDBACK_QUESTIONS.map(
	(question) => question.id,
);
