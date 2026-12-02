export const RECOMMENDATION_FEEDBACK_ROW_TOLERANCE = 80;

export function hasSavedGoalPlan(element) {
	return (
		element?.type === 'image' &&
		Array.isArray(element.path?.steps) &&
		element.path.steps.length > 0 &&
		typeof element.path.planId === 'string' &&
		element.path.planId.trim().length > 0
	);
}

export function hasLegacyGoalPlan(element) {
	return (
		element?.type === 'image' &&
		Array.isArray(element.path?.steps) &&
		element.path.steps.length > 0 &&
		!hasSavedGoalPlan(element)
	);
}

export function getEligibleFeedbackGoals(elements) {
	return (elements ?? []).filter(hasSavedGoalPlan);
}

export function getLegacyFeedbackGoals(elements) {
	return (elements ?? []).filter(hasLegacyGoalPlan);
}

export function sortFeedbackGoalsInReadingOrder(goals) {
	const rows = [];

	[...(goals ?? [])]
		.sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0))
		.forEach((goal) => {
			const goalY = Number(goal.y) || 0;
			const row = rows.find(
				(candidate) => Math.abs(candidate.y - goalY) <= RECOMMENDATION_FEEDBACK_ROW_TOLERANCE,
			);

			if (row) {
				row.goals.push(goal);
				row.y = (row.y + goalY) / 2;
			} else {
				rows.push({ y: goalY, goals: [goal] });
			}
		});

	return rows
		.sort((a, b) => a.y - b.y)
		.flatMap((row) => row.goals.sort((a, b) => (Number(a.x) || 0) - (Number(b.x) || 0)));
}
