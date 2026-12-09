/* eslint-env jest */

import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { useCanvas } from '../Utils/CanvasContext';
import RenderElements from './RenderElements';

jest.mock('../Utils/CanvasContext', () => ({
	useCanvas: jest.fn(),
}));

jest.mock('../Components/CanvasElement', () => {
	const ReactModule = jest.requireActual('react');
	return {
		__esModule: true,
		default: ({ element, onDelete }) =>
			ReactModule.createElement(
				'button',
				{ type: 'button', onClick: () => onDelete(element.id) },
				element.id,
			),
	};
});

describe('RenderElements delete requests', () => {
	let container;
	let root;
	let deleteElement;
	let onRequestDelete;

	beforeEach(() => {
		global.IS_REACT_ACT_ENVIRONMENT = true;
		container = document.createElement('div');
		document.body.appendChild(container);
		root = createRoot(container);
		deleteElement = jest.fn();
		onRequestDelete = jest.fn();
	});

	afterEach(async () => {
		await act(async () => {
			root.unmount();
		});
		container.remove();
		jest.clearAllMocks();
	});

	const renderElements = async (element) => {
		useCanvas.mockReturnValue({
			elements: [element],
			selectedIds: new Set([element.id]),
			isConnecting: false,
			isCreatingArrow: false,
			connections: [],
			arrows: [],
			handleSelect: jest.fn(),
			updateElement: jest.fn(),
			updateElementSize: jest.fn(),
			deleteElement,
			handleScaleStart: jest.fn(),
			handleStartConnection: jest.fn(),
			handleCompleteConnection: jest.fn(),
			handleStartArrow: jest.fn(),
			handleCompleteArrow: jest.fn(),
		});

		await act(async () => {
			root.render(
				<RenderElements
					onOpenPanel={jest.fn()}
					onOpenSubsteps={jest.fn()}
					onRequestDelete={onRequestDelete}
					substepsFocusRequest={null}
					panelAnchorId={null}
				/>,
			);
		});
	};

	it('requests confirmation before deleting an image with a goal stack', async () => {
		await renderElements({
			id: 'goal-stack',
			type: 'image',
			path: { steps: [{ id: 'step-1' }] },
		});

		await act(async () => {
			container.querySelector('button').click();
		});

		expect(onRequestDelete).toHaveBeenCalledWith('goal-stack');
		expect(deleteElement).not.toHaveBeenCalled();
	});

	it('keeps direct deletion for images without a goal stack', async () => {
		await renderElements({ id: 'image', type: 'image', path: null });

		await act(async () => {
			container.querySelector('button').click();
		});

		expect(deleteElement).toHaveBeenCalledWith('image');
		expect(onRequestDelete).not.toHaveBeenCalled();
	});
});
