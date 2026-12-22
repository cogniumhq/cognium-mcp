package store

func Total(prices []int) int {
	sum := 0
	for _, p := range prices {
		if p > 0 {
			sum += p
		}
	}
	return sum
}

func unreachedDiscount(price int) int {
	return price * 9 / 10
}
