import React from 'react';
import { View, Text, StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { FoodType, ClaimStatus } from '../../types/models';

type BadgeType =
  | FoodType
  | ClaimStatus
  | 'active'
  | 'fully_claimed'
  | 'expired'
  | 'cancelled'
  | 'default';

interface BadgeProps {
  label: string;
  type?: BadgeType;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export const Badge: React.FC<BadgeProps> = ({
  label,
  type = 'default',
  style,
  textStyle,
}) => {
  const getBadgeStyle = () => {
    switch (type) {
      case 'vegetarian':
        return { bg: '#dcfce7', text: '#15803d' };
      case 'vegan':
        return { bg: '#ccfbf1', text: '#0f766e' };
      case 'non_vegetarian':
        return { bg: '#fee2e2', text: '#b91c1c' };
      case 'approved':
      case 'completed':
        return { bg: '#dbeafe', text: '#1d4ed8' };
      case 'pending':
        return { bg: '#fef3c7', text: '#b45309' };
      case 'rejected':
      case 'cancelled':
      case 'expired':
        return { bg: '#f3f4f6', text: '#4b5563' };
      case 'fully_claimed':
        return { bg: '#e0e7ff', text: '#4338ca' };
      case 'active':
        return { bg: '#dcfce7', text: '#15803d' };
      default:
        return { bg: '#f3f4f6', text: '#374151' };
    }
  };

  const colors = getBadgeStyle();

  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }, style]}>
      <Text style={[styles.text, { color: colors.text }, textStyle]}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginRight: 6,
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
});
