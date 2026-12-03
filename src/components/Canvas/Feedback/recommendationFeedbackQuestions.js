export const RECOMMENDATION_FEEDBACK_QUESTION_SET_VERSION = 'v1';
export const RECOMMENDATION_FEEDBACK_TITLE =
	'We made a plan for your goal, "{goal}." We want to know what you thought of it.';

export const RECOMMENDATION_FEEDBACK_QUESTIONS = [
	{
		id: 'prior_recommendations',
		type: 'written',
		prompt: 'Have you seen recommendations like these before? If not, what seems new to you?',
	},
	{
		id: 'confidence',
		type: 'rating',
		prompt: 'How confident are you that this would help you?',
		minLabel: 'Not at all confident',
		maxLabel: 'Very confident',
		min: 1,
		max: 5,
	},
	{
		id: 'evaluation',
		type: 'written',
		prompt: 'How would you evaluate this?',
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
